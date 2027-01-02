/* tests/map_guide.test.js — 🧭 지도 특성 → 추천 세팅(analyzeMapGuide) 단위 테스트 (Node 20+ 내장 test runner, 외부 패키지 0)
 *
 * 실행: node --test tests/*.test.js   (또는 node --test tests/map_guide.test.js)
 * 검증 범위
 *  - 실제 사용자 입력 예시 2개(정화 22무리 · 경험치 -75% · 희귀도 +95% / 골드 +142% · 정화 29무리)의 파싱·태그·추천
 *  - 금고 · 성채 · 타락 · 콘텐츠 키워드(의식·균열·탐험·환영·아즈메리 혼백·성소) · 복수 동시 감지
 *  - 일반/미인식 문구 · 빈 입력에서 오류 없이 기본 권장
 *  - PoE2 1.0 정식 표기(땅 치유하기 · 정화된 자의 선물 · 소환의 원 · 심연 서판 …) 사용
 *  - 구버전 미사용 아틀라스 노드 이름 2종이 소스·출력 어디에도 없는지
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../waystone.js');

const ROOT = path.resolve(__dirname, '..');
const MG_DICT = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/map_mods.json'), 'utf8'));

const USER_EX1 = [
  '지역에 정화된 몬스터 무리 22개 추가 등장',
  '지도 내 경험치 획득 75% 감소',
  '발견하는 아이템 희귀도 95% 증가',
  '금빛 영광의 틈새로 어둠이 스며 나옵니다.',
].join('\n');

const USER_EX2 = [
  '이 지역에서 발견하는 골드 142% 증가',
  '지역에 정화된 몬스터 무리 29개 추가 등장',
  '이 물은 그로부터 자양분을 얻는 영혼들을 삼켜 버립니다.',
].join('\n');

const USER_EX3 = [
  '조각난 거울 포함',
  '희귀 몬스터가 복제됨',
  '희귀 몬스터 208% 증가',
].join('\n');

function labels(r) { return r.tags.map((t) => t.label); }
function allText(r) { return JSON.stringify(r); }
function tipText(r) { return r.tips.map((t) => t.text).join('\n'); }
function tabletText(r) {
  return r.tablets.standard.concat(r.tablets.alt).map((t) => t.name + ' ' + t.detail).join('\n');
}

// ================================================================ 1. 빈 입력 · 예시 2개(실사용)
test('빈 입력·공백·null: 오류 없이 empty=true, 태그·카테고리 비어 있음', () => {
  for (const v of ['', '   ', '\n\t  \n', null, undefined]) {
    const r = W.analyzeMapGuide(v);
    assert.equal(r.empty, true);
    assert.equal(r.tags.length, 0);
    assert.equal(r.categories.length, 0);
    assert.equal(r.waystone.advice, '');
    assert.ok(r.verdict.label.length > 0);
  }
});

test('예시 1(실제 사용자 입력): 정화 22무리 · 경험치 -75% · 희귀도 +95%', () => {
  const r = W.analyzeMapGuide(USER_EX1);
  assert.equal(r.empty, false);
  assert.equal(r.facts.cleansed, true);
  assert.equal(r.facts.cleansedPacks, 22);
  assert.equal(r.facts.expPct, -75);
  assert.equal(r.facts.itemRarity, 95);
  assert.equal(r.facts.gold, null);
  assert.equal(r.facts.vault, false);
  assert.equal(r.facts.citadel, false);
  assert.equal(r.facts.corrupted, false);
  assert.deepEqual(r.categories, ['cleansed', 'itemRarity', 'exp']);
  assert.deepEqual(labels(r), ['정화됨 · 22무리', '희귀도 +95%', '경험치 -75%']);
  assert.equal(r.verdict.label, '정화 + 희귀도 꿀맵');

  // 추천 경로석: T15 · 6모드 이상(서판 3슬롯) / 맵에 이미 희귀도 +95% → 아이템 희귀도 욕심 줄이고 몬스터 희귀도·효율·무리 규모
  assert.match(r.waystone.tier, /T15/);
  assert.match(r.waystone.mods, /6모드 이상/);
  assert.match(r.waystone.mods, /서판 3슬롯/);
  assert.deepEqual(r.waystone.priority, ['몬스터 희귀도', '몬스터 효율', '무리 규모']);
  assert.ok(r.waystone.avoid.includes('부활 0'));
  assert.match(r.waystone.advice, /아이템 희귀도 \+95%/);
  assert.match(r.waystone.advice, /몬스터 희귀도 · 효율 · 무리 규모/);

  // 추천 서판 3장: 정석 심연 서판 ×3 + 대체 의식/균열 서판 ×3 (심연 아틀라스 0P)
  assert.equal(r.tablets.standard[0].name, '심연 서판 ×3');
  assert.match(r.tablets.standard[0].detail, /희귀 몬스터 수.*25~35%/);
  assert.match(r.tablets.standard[0].detail, /몬스터 희귀도.*15~20%/);
  assert.match(r.tablets.alt[0].name, /의식.*균열/);
  assert.match(r.tablets.alt[0].detail, /0P/);

  // 주의 · 핵심 팁: 정식 아틀라스 노드명 + 경험치/희귀도/부활 0
  const tips = tipText(r);
  assert.match(tips, /땅 치유하기/);
  assert.match(tips, /정화된 자의 선물/);
  assert.match(tips, /소환의 원/);
  assert.match(tips, /분열의 오브/);
  assert.match(tips, /경험치 획득 -75%/);
  assert.match(tips, /레벨업 포기/);
  assert.match(tips, /아이템 희귀도 \+95%/);
  assert.match(tips, /부활 0.*사망/);
  assert.ok(r.tips.some((t) => t.tone === 'warn'));

  // 미인식 문구("금빛 영광의 틈새…")는 조용히 무시
  assert.ok(!tips.includes('틈새'));
  assert.ok(!tabletText(r).includes('틈새'));
});

test('예시 2(실제 사용자 입력): 골드 +142% · 정화 29무리', () => {
  const r = W.analyzeMapGuide(USER_EX2);
  assert.equal(r.empty, false);
  assert.equal(r.facts.cleansed, true);
  assert.equal(r.facts.cleansedPacks, 29);
  assert.equal(r.facts.gold, 142);
  assert.equal(r.facts.itemRarity, null);
  assert.equal(r.facts.expPct, null);
  assert.deepEqual(r.categories, ['cleansed', 'gold']);
  assert.deepEqual(labels(r), ['정화됨 · 29무리', '골드 +142%']);
  assert.equal(r.verdict.label, '정화 + 골드 꿀맵');

  assert.match(r.waystone.tier, /T15/);
  assert.match(r.waystone.mods, /6모드 이상/);
  assert.deepEqual(r.waystone.priority, ['몬스터 희귀도', '몬스터 효율', '아이템 희귀도']);
  assert.ok(r.waystone.avoid.includes('부활 0'));
  assert.equal(r.tablets.standard[0].name, '심연 서판 ×3');
  assert.match(r.tablets.alt[0].name, /의식.*균열/);

  const tips = tipText(r);
  assert.match(tips, /골드 \+142%/);
  assert.match(tips, /리필/);
  assert.match(tips, /땅 치유하기/);
  assert.match(tips, /정화된 자의 선물/);
  assert.match(tips, /소환의 원/);
  assert.match(tips, /분열의 오브/);
  assert.match(tips, /최대 30에 가까움/);
  assert.ok(!tips.includes('자양분'));
});

// ================================================================ 2. 금고 · 성채 · 타락
test('금고: 경로석 자체엔 전용 옵션·매찬 미적용 → 싼 T15 + 금고 상자 연금술 → 엑잘 크래프팅', () => {
  const r = W.analyzeMapGuide('지도에 금고 3개 추가 등장');
  assert.equal(r.facts.vault, true);
  assert.ok(labels(r).includes('금고'));
  assert.match(r.verdict.label, /금고/);
  assert.match(r.waystone.tier, /T15/);
  assert.match(r.waystone.tier, /싼/);
  assert.ok(r.waystone.priority.some((x) => /아이템 희귀도/.test(x)));
  assert.ok(r.waystone.avoid.some((x) => /비싼 4카\+/.test(x)));
  assert.ok(r.waystone.avoid.some((x) => /135%\+/.test(x)));
  const tips = tipText(r);
  for (const kw of ['금고 전용 옵션', '매찬 미적용', '싼 T15', '연구자', '화려한', '보석 상인', '지도제작자', '연금술', '엑잘']) {
    assert.ok(tips.includes(kw), '금고 팁에 ' + kw);
  }
  assert.match(r.tablets.standard[0].detail, /지도에 금고/);
});

test('성채: 경로석 출현 확률 135%+ 고가 경로석 투입 · 위기 조각', () => {
  const r = W.analyzeMapGuide('철의 성채\n지역 몬스터 레벨 +1');
  assert.equal(r.facts.citadel, true);
  assert.equal(r.facts.corrupted, false);
  assert.ok(labels(r).includes('성채'));
  assert.match(r.verdict.label, /성채/);
  assert.ok(r.waystone.priority.some((x) => /경로석 출현 확률 135%\+/.test(x)));
  assert.ok(r.waystone.avoid.includes('부활 0'));
  const tips = tipText(r);
  assert.match(tips, /135%/);
  assert.match(tips, /위기 조각/);
  assert.match(tips, /고대 위기 조각/);
  assert.match(tips, /빛바랜 위기 조각/);
  assert.match(tips, /풍화된 위기 조각/);
});

test('타락: 타락 속성 주의 · 6모드+ · 사망 주의', () => {
  const r = W.analyzeMapGuide('타락한 지역\n지역 몬스터 레벨 +1');
  assert.equal(r.facts.corrupted, true);
  assert.equal(r.facts.cleansed, false);
  assert.ok(labels(r).includes('타락'));
  const tips = tipText(r);
  assert.match(tips, /타락 속성 주의/);
  assert.match(tips, /6모드\+/);
  assert.match(tips, /사망/);
  assert.ok(r.waystone.avoid.includes('부활 0'));
});

// ================================================================ 3. 콘텐츠 키워드 6종 · 복수 동시 감지
test('콘텐츠 키워드 6종(의식·균열·탐험·환영·아즈메리 혼백·성소) 각각 감지 + 핵심 팁·서판 방향', () => {
  const cases = [
    ['의식', 'ritual', '지도에 의식 1개 추가 등장', /징조/, /의식 서판/],
    ['균열', 'breach', '지도에 균열 1개 추가 등장', /균열/, /균열 서판/],
    ['탐험', 'expedition', '지도에 탐험 1개 추가 등장', /탐험/, /탐험 서판/],
    ['환영', 'deli', '지도에 환영 1개 추가 등장', /환영/, /환영 서판/],
    ['아즈메리 혼백', 'azmeri', '지도에 아즈메리 혼백 1개 추가 등장', /아즈메리 혼백/, /아즈메리 혼백 서판/],
    ['성소', 'shrine', '지도에 성소 1개 추가 등장', /성소/, /성소 서판/],
  ];
  for (const [name, key, text, tipRx, tabRx] of cases) {
    const r = W.analyzeMapGuide(text);
    assert.equal(r.facts[key], true, name + ' 감지');
    assert.ok(r.categories.includes(key), name + ' 카테고리');
    assert.ok(labels(r).includes(name), name + ' 태그');
    assert.match(tipText(r), tipRx, name + ' 팁');
    assert.match(tabletText(r), tabRx, name + ' 서판 방향');
  }
});

test('복수 동시 감지: 정화 + 유폐된 광분 + 골드 + 희귀도 + 경험치 + 아즈메리 혼백', () => {
  const text = [
    '지역에 정화된 몬스터 무리 25개 추가 등장',
    '지역에 유폐된 광분 등장',
    '이 지역에서 발견하는 골드 120% 증가',
    '발견하는 아이템 희귀도 80% 증가',
    '지도 내 경험치 획득 70% 감소',
    '지도에 아즈메리 혼백 1개 추가 등장',
  ].join('\n');
  const r = W.analyzeMapGuide(text);
  for (const k of ['cleansed', 'immuredFury', 'gold', 'itemRarity', 'exp', 'azmeri']) {
    assert.ok(r.categories.includes(k), '카테고리 ' + k);
  }
  assert.deepEqual(labels(r), ['정화됨 · 25무리', '유폐된 광분', '골드 +120%', '희귀도 +80%', '경험치 -70%', '아즈메리 혼백']);
  assert.equal(r.tablets.standard[0].name, '심연 서판 ×3');
  assert.ok(r.tablets.alt.some((t) => /아즈메리 혼백/.test(t.name)));
  assert.match(tipText(r), /유폐된 광분/);
  assert.match(tipText(r), /정화된 자의 선물/);
});

// ================================================================ 4. 단독 특성 · 일반/미인식 문구
test('단독 특성: 희귀도 +95%(정화 없음) → 아이템 희귀도 욕심 줄이고 몬스터 희귀도·효율·무리 규모 집중', () => {
  const r = W.analyzeMapGuide('발견하는 아이템 희귀도 95% 증가');
  assert.equal(r.facts.itemRarity, 95);
  assert.equal(r.facts.cleansed, false);
  assert.deepEqual(r.waystone.priority, ['몬스터 희귀도', '몬스터 효율', '무리 규모']);
  assert.match(tipText(r), /몬스터 희귀도 · 효율 · 무리 규모/);
  assert.match(tipText(r), /아이템 희귀도 \+95%/);
});

test('단독 특성: 경험치 -75%(정화 없음) → 레벨업 포기 · 드롭/파밍 전용', () => {
  const r = W.analyzeMapGuide('지도 내 경험치 획득 75% 감소');
  assert.equal(r.facts.expPct, -75);
  assert.equal(r.verdict.label, '경험치 포기 — 드롭/파밍 전용');
  assert.match(tipText(r), /레벨업 포기/);
  assert.match(tipText(r), /파밍 전용/);
  assert.match(tipText(r), /부캐|레벨 여유/);
});

test('일반 지도·미인식 문구: 오류 없이 기본 권장(T15 · 0카 일반맵 직접 돌기 · 4카+ 판매/보관)', () => {
  const r = W.analyzeMapGuide('동굴 지역입니다.\n어둠이 깔려 있습니다.');
  assert.equal(r.empty, false);
  assert.equal(r.categories.length, 0);
  assert.deepEqual(labels(r), ['일반 지도']);
  assert.equal(r.verdict.label, '일반 지도 — 특수 특성 미감지');
  assert.equal(r.waystone.advice, 'T15 · 0카 일반맵은 직접 돌기, 4카+ 경로석은 판매 또는 성채/정화용 보관');
  assert.ok(r.waystone.advice.includes('0카 일반맵은 직접 돌기'));
  assert.ok(r.waystone.advice.includes('4카+ 경로석은 판매 또는 성채/정화용 보관'));
  assert.ok(r.tablets.standard.length >= 1);
  assert.ok(r.tips.length >= 1);
});

// ================================================================ 5. 예시 배열 · 정식 표기 · 미사용 노드 부재
test('MAP_GUIDE_EXAMPLES: 빠른 예시 5개, 예시 1·2는 실제 사용자 입력 원문과 문자 단위 동일 · 5번은 분열된 호수', () => {
  assert.ok(Array.isArray(W.MAP_GUIDE_EXAMPLES));
  assert.equal(W.MAP_GUIDE_EXAMPLES.length, 5);
  W.MAP_GUIDE_EXAMPLES.forEach((e) => {
    assert.equal(typeof e.id, 'string');
    assert.equal(typeof e.name, 'string');
    assert.ok(e.text.length > 0);
  });
  assert.equal(W.MAP_GUIDE_EXAMPLES[0].text, USER_EX1);
  assert.equal(W.MAP_GUIDE_EXAMPLES[1].text, USER_EX2);
  assert.ok(W.MAP_GUIDE_EXAMPLES[2].text.includes('금고'));
  assert.ok(W.MAP_GUIDE_EXAMPLES[3].text.includes('성채'));
  assert.equal(W.MAP_GUIDE_EXAMPLES[4].text, USER_EX3);
});

test('분열된 호수(실제 사용자 입력): 조각난 거울 · 희귀 몬스터가 복제됨 · 희귀 몬스터 208% 증가', () => {
  const r = W.analyzeMapGuide(USER_EX3);
  assert.equal(r.empty, false);
  assert.equal(r.facts.fracturedLake, true);
  assert.equal(r.facts.fragmentedMirror, true);
  assert.equal(r.facts.rareDuplicate, true);
  assert.equal(r.facts.rarePct, 208);
  assert.ok(!labels(r).includes('일반 지도'), '일반 지도 배지가 뜨면 안 된다');
  for (const l of ['분열된 호수', '조각난 거울', '희귀 복제', '희귀 몬스터 +208%']) {
    assert.ok(labels(r).includes(l), '태그 ' + l);
  }
  for (const k of ['fracturedLake', 'fragmentedMirror', 'rareDuplicate', 'rarePct']) {
    assert.ok(r.categories.includes(k), '카테고리 ' + k);
  }
  // verdict: 일반 지도 아님 · 특급 희귀도 맵 상향
  assert.ok(!r.verdict.label.includes('일반 지도'));
  assert.match(r.verdict.label, /분열된 호수/);
  assert.match(r.verdict.label, /특급 희귀도 맵/);
  assert.equal(r.verdict.tone, 'good');

  // 추천 경로석: T15 · 6모드 이상(서판 3슬롯) / 우선 아이템 희귀도·몬스터 희귀도·몬스터 효율 / 피할 부활 0·치명타·추가 카오스
  assert.match(r.waystone.tier, /T15/);
  assert.match(r.waystone.mods, /6모드 이상/);
  assert.match(r.waystone.mods, /서판 3슬롯/);
  assert.deepEqual(r.waystone.priority, ['아이템 희귀도', '몬스터 희귀도', '몬스터 효율']);
  assert.deepEqual(r.waystone.avoid, ['부활 0', '치명타', '추가 카오스']);
  assert.ok(!r.waystone.advice.includes('0카 일반맵은 직접 돌기'));
  assert.match(r.waystone.advice, /분열된 호수/);
  assert.match(r.waystone.advice, /조각난 거울/);

  // 추천 서판 3장: 희귀 몬스터 수 · 몬스터 희귀도 증가 서판 3장 (의식/균열 또는 심연/환영 조합 대체)
  assert.equal(r.tablets.standard[0].name, '희귀 몬스터 수 · 몬스터 희귀도 서판 ×3');
  assert.match(r.tablets.standard[0].detail, /희귀 몬스터 수/);
  assert.match(r.tablets.standard[0].detail, /몬스터 희귀도/);
  assert.ok(r.tablets.alt.some((t) => /의식.*균열/.test(t.name) && /심연.*환영/.test(t.name + ' ' + t.detail)));

  // 핵심 팁: 황혼/석양/음영/어둑한 반지·목걸이 · 바스러진 질문 · 1% 확률 · 부활 0/치명타/추가 카오스
  const tips = tipText(r);
  for (const kw of ['황혼', '석양', '음영', '어둑한', '반지', '목걸이', '바스러진 질문', '1% 확률', '조각난 거울',
    '희귀 몬스터가 복제됨', '희귀 몬스터 +208%', '특급 희귀도 맵', '부활 0', '치명타', '추가 카오스']) {
    assert.ok(tips.includes(kw), '팁에 ' + kw);
  }
  assert.ok(r.tips.some((t) => t.tone === 'warn'));
});

test('희귀 몬스터 복제 단독 · 희귀 몬스터 +N% 단독 감지 (일반 지도 폴백 금지)', () => {
  let r = W.analyzeMapGuide('희귀 몬스터 복제');
  assert.equal(r.facts.rareDuplicate, true);
  assert.equal(r.facts.fracturedLake, false);
  assert.ok(!labels(r).includes('일반 지도'));
  assert.ok(labels(r).includes('희귀 복제'));
  assert.match(r.verdict.label, /희귀 복제/);
  assert.deepEqual(r.waystone.avoid, ['부활 0', '치명타', '추가 카오스']);
  assert.ok(!r.waystone.advice.includes('0카 일반맵은 직접 돌기'));

  r = W.analyzeMapGuide('희귀 몬스터 85% 증가');
  assert.equal(r.facts.rarePct, 85);
  assert.ok(labels(r).includes('희귀 몬스터 +85%'));
  assert.ok(!labels(r).includes('일반 지도'));
  assert.match(r.verdict.label, /희귀 몬스터 \+85%/);
  assert.ok(!r.verdict.label.includes('특급'));

  r = W.analyzeMapGuide('희귀 몬스터 120% 증가');
  assert.equal(r.facts.rarePct, 120);
  assert.match(r.verdict.label, /특급 희귀도 맵/);
  assert.equal(r.verdict.tone, 'good');

  // poe2db 표기(범위)도 첫 수치를 읽고, 이름만 있어도 고유 지도로 감지
  r = W.analyzeMapGuide('분열된 호수\n희귀 몬스터 (150— 300)% 증가');
  assert.equal(r.facts.fracturedLake, true);
  assert.equal(r.facts.rarePct, 150);
  assert.ok(labels(r).includes('분열된 호수'));
  assert.ok(labels(r).includes('조각난 거울'));
});

test('PoE2 1.0 정식 한국어 표기 사용: 땅 치유하기 · 정화된 자의 선물 · 소환의 원 · 심연 서판 · 금고 상인 4종 · 경로석 출현 확률 135%+', () => {
  const ws = fs.readFileSync(path.join(ROOT, 'waystone.js'), 'utf8');
  for (const kw of ['땅 치유하기', '정화된 자의 선물', '소환의 원', '성소', '아즈메리 혼백', '심연 서판',
    '연구자', '화려한', '보석 상인', '지도제작자', '연금술 → 엑잘', '경로석 출현 확률 135%+',
    '심연의 나락 도달 확률', '희귀 몬스터 수', '몬스터 희귀도', '분열의 오브', '유폐된 광분',
    '분열된 호수', '조각난 거울', '바스러진 질문', '황혼', '석양', '음영', '어둑한']) {
    assert.ok(ws.includes(kw), 'waystone.js 에 "' + kw + '" 가 있어야 한다');
  }
});

test('구버전 미사용 아틀라스 노드 이름 2종은 소스·출력 어디에도 없다', () => {
  const banned = ['머나먼 거리에서', '추가 정화된 무리'];
  const files = ['waystone.js', 'app.js', 'index.html', 'README.md'];
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const b of banned) assert.ok(!text.includes(b), f + ' 에 "' + b + '" 가 있으면 안 된다');
  }
  for (const ex of W.MAP_GUIDE_EXAMPLES) {
    const r = W.analyzeMapGuide(ex.text);
    for (const b of banned) assert.ok(!allText(r).includes(b), ex.id + ' 출력에 "' + b + '" 가 있으면 안 된다');
  }
});

// ================================================================ 6. poe2db 1.0 사전(data/map_mods.json) + 범용 효과 패턴
test('data/map_mods.json: poe2db.tw/kr 1.0 사전 구조 · 필수 항목 · 금지 표기 부재', () => {
  assert.equal(typeof MG_DICT.updatedAt, 'string');
  assert.match(MG_DICT.source, /poe2db\.tw\/kr/);
  assert.ok(Array.isArray(MG_DICT.entries));
  assert.ok(MG_DICT.entries.length >= 150, '항목 수 ' + MG_DICT.entries.length);
  const byName = {};
  for (const e of MG_DICT.entries) {
    assert.equal(typeof e.name, 'string');
    assert.equal(typeof e.category, 'string');
    assert.equal(typeof e.effect, 'string');
    assert.ok(e.name.trim().length > 0 && e.effect.trim().length > 0);
    assert.ok(Array.isArray(e.tags));
    byName[e.name] = e;
  }
  // 1.0 지도 콘텐츠 / 지도 전설 / 고유 지도 / 정화됨 / 은신처
  for (const nm of ['활력 넘치는 군대', '보급품이 빵빵한 군대', '힘이 되는 전투', '심화 교육', '전문적인 군대',
    '전우들', '추가적인 기법', '불멸의 조각', '비전 떼', '분열된 호수', '때묻지 않은 낙원', '정화의 오벨리스크',
    '커져가는 탐욕', '유폐된 광분', '은신처']) {
    assert.ok(byName[nm], '사전에 ' + nm);
  }
  assert.equal(byName['비전 떼'].effect, '모든 몬스터가 마법 이상으로 등장');
  assert.equal(byName['활력 넘치는 군대'].effect, '모든 몬스터가 마법 이상으로 등장');
  assert.equal(byName['전우들'].effect, '모든 희귀 몬스터가 복제됨');
  assert.equal(byName['추가적인 기법'].effect, '희귀 몬스터가 무작위 속성 1개 추가 보유');
  assert.match(byName['불멸의 조각'].effect, /무한히 부활/);
  assert.match(byName['분열된 호수'].effect, /희귀 몬스터가 복제됨/);
  assert.match(byName['분열된 호수'].effect, /조각난 거울 포함/);
  assert.match(byName['때묻지 않은 낙원'].effect, /경험치/);
  const cats = new Set(MG_DICT.entries.map((e) => e.category));
  for (const c of ['지도 전설', '지도 콘텐츠', '고유 지도', '정화됨', '은신처']) assert.ok(cats.has(c), '카테고리 ' + c);
  const raw = JSON.stringify(MG_DICT);
  for (const b of ['머나먼 거리에서', '추가 정화된 무리', 'DNT']) assert.ok(!raw.includes(b), '사전에 ' + b + ' 금지');
  // 컴팩트하게 수십 KB 이하
  assert.ok(fs.statSync(path.join(ROOT, 'data/map_mods.json')).size < 60 * 1024, '사전 크기 60KB 이하');
});

test('실전 입력: `비전 떼` + `모든 몬스터가 마법 이상으로 등장` → 일반 지도 금지 · 전원 마법+ · 경험치·드롭·희귀도 추천', () => {
  const text = ['비전 떼', '모든 몬스터가 마법 이상으로 등장'].join('\n');
  const r = W.analyzeMapGuide(text, MG_DICT);
  assert.equal(r.empty, false);
  assert.equal(r.facts.allMagic, true);
  assert.ok(!labels(r).includes('일반 지도'), '일반 지도 배지가 뜨면 안 된다');
  assert.ok(labels(r).includes('전원 마법+'), '전원 마법+ 배지');
  assert.ok(!/일반 지도/.test(r.verdict.label));
  assert.match(r.verdict.label, /전원 마법\+/);
  assert.match(r.verdict.label, /경험치·드롭·마법 몬스터 희귀도/);
  assert.equal(r.verdict.tone, 'good');
  // 경로석: T15 · 6모드+ · 무리 규모·효율·희귀도 추천
  assert.match(r.waystone.tier, /T15/);
  assert.match(r.waystone.mods, /6모드\+/);
  assert.deepEqual(r.waystone.priority, ['무리 규모', '몬스터 효율', '아이템 희귀도']);
  assert.match(r.waystone.advice, /전원 마법\+/);
  // 아틀라스 시너지(영겁의 오염) + 꿀맵 표현
  const tips = tipText(r);
  assert.match(tips, /영겁의 오염/);
  assert.match(tips, /마법 몬스터 110% 증폭/);
  assert.match(tips, /경험치·드롭·마법 몬스터 희귀도/);
  assert.ok(tabletText(r).includes('서판'));
  // 사전 매칭: 비전 떼(지도 전설) 정식 이름·카테고리·효과·태그
  const hit = r.dictMatches.find((d) => d.name === '비전 떼');
  assert.ok(hit, '비전 떼 사전 매칭');
  assert.equal(hit.category, '지도 전설');
  assert.equal(hit.effect, '모든 몬스터가 마법 이상으로 등장');
  assert.ok(hit.tags.includes('전원 마법+'));
  assert.ok(labels(r).includes('비전 떼 · 지도 전설'), '정식 이름 배지');
  assert.ok(r.dictMatches.some((d) => d.name === '활력 넘치는 군대' && d.category === '지도 콘텐츠'), '같은 효과의 1.0 지도 콘텐츠도 매칭');
  // 사전 없이도 (기존 호출 호환) 같은 패턴 분석
  const r0 = W.analyzeMapGuide(text);
  assert.ok(labels(r0).includes('전원 마법+') && !labels(r0).includes('일반 지도'));
  assert.equal(r0.dictMatches.length, 0);
  assert.match(r0.verdict.label, /전원 마법\+/);
});

test('범용 패턴: 몬스터 레벨 +1 · 경험치 200% 증가 · 희귀 속성 +1 · 무한 부활 · 장비 외 드롭 · 은신처 · 정화 추가 효과', () => {
  // 몬스터 레벨 +N → 고티어 베이스/상위 드롭 파밍 구간
  let r = W.analyzeMapGuide('몬스터 레벨 +1', MG_DICT);
  assert.equal(r.facts.monsterLevel, 1);
  assert.ok(labels(r).includes('몬스터 레벨 +1'));
  assert.ok(!labels(r).includes('일반 지도'));
  assert.match(r.verdict.label, /몬스터 레벨 \+1/);
  assert.match(tipText(r), /고티어 베이스/);
  assert.ok(r.dictMatches.some((d) => d.name === '심화 교육' && d.category === '지도 콘텐츠'));

  // 경험치 +N% (몬스터가 주는 경험치 N% 증가 / 경험치 획득 N% 증가)
  r = W.analyzeMapGuide('경험치 200% 증가', MG_DICT);
  assert.equal(r.facts.expPct, 200);
  assert.ok(labels(r).includes('경험치 +200%'));
  assert.match(r.verdict.label, /레벨업 꿀맵/);
  assert.equal(r.verdict.tone, 'good');
  assert.match(tipText(r), /레벨업 꿀맵/);
  assert.ok(r.dictMatches.some((d) => d.name === '힘이 되는 전투'));
  r = W.analyzeMapGuide('몬스터가 주는 경험치 200% 증가');
  assert.equal(r.facts.expPct, 200);
  assert.ok(labels(r).includes('경험치 +200%'));
  // 기존 감소 표기는 그대로 음수
  assert.equal(W.analyzeMapGuide('지도 내 경험치 획득 75% 감소').facts.expPct, -75);

  // 희귀 몬스터가 무작위 속성 N개 추가 보유 → 희귀 속성 +N & 난이도 주의
  r = W.analyzeMapGuide('희귀 몬스터가 무작위 속성 1개 추가 보유', MG_DICT);
  assert.equal(r.facts.rareAffix, 1);
  assert.ok(labels(r).includes('희귀 속성 +1'));
  assert.match(r.verdict.label, /희귀 속성 \+1/);
  assert.match(r.verdict.label, /난이도 주의/);
  assert.ok(r.tips.some((t) => t.tone === 'warn'));
  assert.ok(r.dictMatches.some((d) => d.name === '추가적인 기법'));

  // 모든 희귀 몬스터가 복제됨 / 희귀 몬스터 N마리가 복제됨 → 희귀 복제 계열
  r = W.analyzeMapGuide('모든 희귀 몬스터가 복제됨');
  assert.equal(r.facts.rareDuplicate, true);
  assert.ok(labels(r).includes('희귀 복제'));
  assert.match(r.verdict.label, /희귀 복제/);
  r = W.analyzeMapGuide('희귀 몬스터 5마리가 복제됨', MG_DICT);
  assert.equal(r.facts.rareDuplicate, true);
  assert.equal(r.facts.rareDupCount, 5);
  assert.ok(labels(r).includes('희귀 복제 ×5'));
  assert.ok(r.dictMatches.some((d) => d.name === '힘의 메아리'));

  // 무한히 부활할 수 있음 → 무한 부활, 고위험 8모드 가능
  r = W.analyzeMapGuide('지역 내 플레이어들이 무한히 부활할 수 있음', MG_DICT);
  assert.equal(r.facts.infiniteRevive, true);
  assert.ok(labels(r).includes('무한 부활'));
  assert.ok(!labels(r).includes('일반 지도'));
  assert.match(r.verdict.label, /무한 부활/);
  assert.match(r.waystone.mods, /8모드/);
  assert.match(tipText(r), /8모드/);
  assert.ok(r.dictMatches.some((d) => d.name === '불멸의 조각' && d.category === '지도 전설'));

  // 몬스터가 장비 대신 다른 아이템을 떨어뜨림 → 장비 외 드롭
  r = W.analyzeMapGuide('몬스터가 장비 대신 다른 아이템을 떨어뜨림', MG_DICT);
  assert.equal(r.facts.nonEquipDrop, true);
  assert.ok(labels(r).includes('장비 외 드롭'));
  assert.match(r.verdict.label, /장비 외 드롭/);
  assert.match(tipText(r), /화폐/);
  assert.ok(r.dictMatches.some((d) => d.name === '몬스터가 장비 대신 다른 아이템' && d.category === '정화됨'));

  // 은신처가 등장 → 은신처, 전멸 시 개인 은신처 해금
  r = W.analyzeMapGuide('은신처가 등장합니다. 지역의 적을 모조리 소탕하면 개인 은신처가 해제됩니다.', MG_DICT);
  assert.equal(r.facts.hideout, true);
  assert.ok(labels(r).includes('은신처'));
  assert.match(r.verdict.label, /은신처 해금/);
  assert.match(tipText(r), /개인 은신처 해금/);
  assert.ok(r.dictMatches.some((d) => d.name === '은신처' && d.category === '은신처'));

  // 정화 추가 효과: 유폐된 광분 · 정화의 오벨리스크 · 커져가는 탐욕
  r = W.analyzeMapGuide('지역에 정화의 오벨리스크 등장', MG_DICT);
  assert.equal(r.facts.obelisk, true);
  assert.ok(labels(r).includes('정화의 오벨리스크'));
  assert.ok(r.dictMatches.some((d) => d.name === '정화의 오벨리스크' && d.category === '정화됨'));
  r = W.analyzeMapGuide('지역 내 플레이어들이 커져가는 탐욕 보유', MG_DICT);
  assert.equal(r.facts.greed, true);
  assert.ok(labels(r).includes('커져가는 탐욕'));
  assert.equal(r.verdict.tone, 'warn');
});

test('사전 매칭: 이름만 있는 입력 · 고유 지도 · 정화됨 · 깨진 사전에도 오류 없음', () => {
  // 이름만 붙여넣어도 사전으로 식별 (일반 지도 금지)
  let r = W.analyzeMapGuide('불멸의 조각', MG_DICT);
  assert.ok(!labels(r).includes('일반 지도'));
  assert.ok(labels(r).includes('불멸의 조각 · 지도 전설'));
  assert.match(r.verdict.label, /사전 매칭/);
  assert.ok(r.dictMatches.some((d) => d.name === '불멸의 조각' && d.tags.includes('무한 부활')));

  // 고유 지도: 분열된 호수 · 때묻지 않은 낙원
  r = W.analyzeMapGuide('분열된 호수\n희귀 몬스터가 복제됨\n희귀 몬스터 (150 — 300)% 증가\n조각난 거울 포함', MG_DICT);
  assert.ok(r.dictMatches.some((d) => d.name === '분열된 호수' && d.category === '고유 지도'));
  assert.ok(labels(r).includes('분열된 호수'));
  r = W.analyzeMapGuide('때묻지 않은 낙원\n지도 내 경험치 획득 (200 — 400)% 증가\n몬스터가 아이템을 떨어뜨리지 않음', MG_DICT);
  assert.equal(r.facts.expPct, 200);
  assert.ok(labels(r).includes('때묻지 않은 낙원 · 고유 지도'));

  // 실제 사용자 입력 1·2의 활성 문구는 정화됨 사전 항목과도 맞는다 (범위 수치 검증 포함)
  r = W.analyzeMapGuide(USER_EX1, MG_DICT);
  assert.ok(r.dictMatches.some((d) => d.name === '경험치 감소 + 희귀도' && d.category === '정화됨'));
  r = W.analyzeMapGuide(USER_EX2, MG_DICT);
  assert.ok(r.dictMatches.some((d) => d.name === '골드 100~150% 증가' && d.category === '정화됨'));
  // 범위 밖 수치는 다른 고유 지도와 잘못 엮이지 않는다
  assert.ok(!r.dictMatches.some((d) => d.name === '조난자'));

  // 깨진/빈 사전에도 오류 없이 패턴 분석만 수행
  for (const bad of [null, {}, { entries: [] }, { entries: 'nope' }, { entries: [null, {}, { name: 'x' }] }]) {
    const rb = W.analyzeMapGuide('모든 몬스터가 마법 이상으로 등장', bad);
    assert.ok(labels(rb).includes('전원 마법+'));
    assert.ok(!labels(rb).includes('일반 지도'));
    assert.ok(Array.isArray(rb.dictMatches));
  }
});
