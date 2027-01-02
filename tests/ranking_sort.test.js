/* tests/ranking_sort.test.js — ranking.js 정렬 단위 테스트 (Node 20+ 내장 test runner, 외부 패키지 0)
 *
 * 현재 DIV·현재 CH·현재 EX·수수료(골드) 컬럼의 오름차순(▲)/내림차순(▼) 토글,
 * null·undefined·NaN(값 없음) 의 항상 맨 아래 배치, 실제 숫자 값 비교(문자열 비교 금지),
 * 엑잘티드 오브(CurrencyAddModToRare) 시세 기반 현재 EX 환산, 기존 정렬(점수·pb72 등) 유지를 검증한다.
 *
 * 실행: node --test tests/*.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require(path.join(__dirname, '..', 'ranking.js'));
const { applyRanking, defaultsAll, RANK_SORTS, TOGGLE_SORTS, SCALP, chDivGap, goldEff, scalpPass } = globalThis.RankCore;

const EX_SID = 'CurrencyAddModToRare';

// ranking/{days}.json rows 컬럼 순서 (scripts/sync_prices.py COLS와 동일)
const COLS = ['sid', 'ptsDiv', 'ptsCh', 'divChg', 'chChg', 'r2', 'slope', 'mdd',
  'lastDiv', 'lastCh', 'pb72Div', 'pb72Ch', 'peak72Div', 'peak72Ch',
  'volDPerDay', 'volChPerDay', 'score', 'rawDivChg', 'rawChChg',
  'rawVolD', 'rawVolCh', 'upPos', 'volChPerDayNorm'];

function mkRow(sid, o) {
  o = o || {};
  const r = new Array(COLS.length).fill(null);
  r[0] = sid;
  r[1] = o.ptsDiv !== undefined ? o.ptsDiv : 100;
  r[2] = o.ptsCh !== undefined ? o.ptsCh : 100;
  r[3] = o.divChg !== undefined ? o.divChg : 1;
  r[4] = o.chChg !== undefined ? o.chChg : 1;
  r[5] = o.r2 !== undefined ? o.r2 : 0.5;
  r[6] = 0.001;
  r[7] = o.mdd !== undefined ? o.mdd : -5;
  r[8] = o.lastDiv !== undefined ? o.lastDiv : null;
  r[9] = o.lastCh !== undefined ? o.lastCh : null;
  r[10] = o.pb72Div !== undefined ? o.pb72Div : null;
  r[14] = o.volDPerDay !== undefined ? o.volDPerDay : 100;
  r[15] = o.volChPerDay !== undefined ? o.volChPerDay : 100;
  r[16] = o.score !== undefined ? o.score : null;
  r[17] = o.rawDivChg !== undefined ? o.rawDivChg : 1;
  r[18] = o.rawChChg !== undefined ? o.rawChChg : 1;
  r[19] = o.rawVolD !== undefined ? o.rawVolD : 100;
  r[20] = 100;
  r[21] = 1;
  r[22] = o.volChPerDayNorm !== undefined ? o.volChPerDayNorm : r[15];
  return r;
}

/* 엑잘티드 오브 1 EX = 0.0025 DIV = 0.05 CH (같은 랭킹 파일의 EX 행 마지막 관측값)
 * A: DIV 4    CH 80    fee 120  → EX 1600
 * B: DIV 10   CH 200   fee 1000 → EX 4000
 * C: DIV 0.5  CH 없음  fee 360  → EX 200   (DIV 기준)
 * D: DIV 없음 CH 30    fee 없음 → EX 600   (CH 기준 폴백)
 * E: DIV NaN  CH NaN   fee NaN  → EX 없음  (값 없음은 항상 맨 아래)
 * F: DIV 1    CH 20    fee 120  → EX 400
 */
function buildFixture() {
  const defs = [
    { sid: EX_SID, ko: '엑잘티드 오브', en: 'Exalted Orb', fee: 120, lastDiv: 0.0025, lastCh: 0.05, score: 0, pb72Div: null },
    { sid: 'A', ko: '에이', en: 'A', fee: 120, lastDiv: 4, lastCh: 80, score: 10, pb72Div: -20 },
    { sid: 'B', ko: '비', en: 'B', fee: 1000, lastDiv: 10, lastCh: 200, score: 5, pb72Div: -5 },
    { sid: 'C', ko: '씨', en: 'C', fee: 360, lastDiv: 0.5, lastCh: null, score: 1, pb72Div: null },
    { sid: 'D', ko: '디', en: 'D', fee: null, lastDiv: null, lastCh: 30, score: null, pb72Div: -50 },
    { sid: 'E', ko: '이', en: 'E', fee: NaN, lastDiv: NaN, lastCh: NaN, score: 0, pb72Div: NaN },
    { sid: 'F', ko: '에프', en: 'F', fee: 120, lastDiv: 1, lastCh: 20, score: 3, pb72Div: 0 },
  ];
  const bySid = {};
  const rows = defs.map((d) => {
    bySid[d.sid] = { id: d.sid, sid: d.sid, ko: d.ko, en: d.en, fee: d.fee, cat: '화폐' };
    return mkRow(d.sid, d);
  });
  const file = {
    days: 7, windowStart: 0, windowEnd: 3600, minPts: 1, spanDays: 7, distinctHours: 10,
    totalRows: rows.length, cols: COLS, rows: rows,
  };
  return { file: file, ctx: { bySid: bySid } };
}

function run(sort, dir, opts) {
  const fx = buildFixture();
  const p = Object.assign({
    days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div',
    sort: sort, dir: dir, limit: 0, cat: '', showAll: 1,
  }, opts || {});
  return applyRanking(fx.file, p, fx.ctx);
}

// 값이 없는 항목(EX 없음은 E 하나 — 다른 항목은 모두 EX가 환산된다)
const order = (res) => res.items.map((it) => it.sid);

test('RANK_SORTS · TOGGLE_SORTS 에 새 정렬 키가 등록돼 있다', () => {
  for (const k of ['lastDiv', 'lastCh', 'lastEx', 'fee']) {
    assert.ok(RANK_SORTS.includes(k), 'RANK_SORTS 에 ' + k);
    assert.ok(TOGGLE_SORTS.includes(k), 'TOGGLE_SORTS 에 ' + k);
  }
  // 기존 정렬 키 유지
  for (const k of ['score', 'div_chg', 'ch_chg', 'r2', 'mdd', 'pb72', 'vol']) {
    assert.ok(RANK_SORTS.includes(k), 'RANK_SORTS 에 ' + k);
  }
});

test('현재 DIV: 내림차순 — 숫자 내림차순, 값 없음(null·NaN)은 맨 아래', () => {
  const res = run('lastDiv', 'desc');
  assert.equal(res.dir, 'desc');
  assert.deepEqual(order(res), ['B', 'A', 'F', 'C', EX_SID, 'E', 'D']);
  // 10 > 4 > 1 > 0.5 > 0.0025 (문자열 비교라면 '4' > '10' 이 되어 A가 앞에 온다)
});

test('현재 DIV: 오름차순 — 숫자 오름차순, 값 없음은 여전히 맨 아래', () => {
  const res = run('lastDiv', 'asc');
  assert.equal(res.dir, 'asc');
  assert.deepEqual(order(res), [EX_SID, 'C', 'F', 'A', 'B', 'E', 'D']);
});

test('현재 CH: 오름차순/내림차순 + null·NaN 맨 아래', () => {
  assert.deepEqual(order(run('lastCh', 'asc')), [EX_SID, 'F', 'D', 'A', 'B', 'C', 'E']);
  assert.deepEqual(order(run('lastCh', 'desc')), ['B', 'A', 'D', 'F', EX_SID, 'C', 'E']);
});

test('수수료: 오름차순/내림차순 — 실제 숫자 비교 + null·NaN 맨 아래 + 동률은 점수 내림', () => {
  // fee: A 120, B 1000, C 360, F 120, D null, E NaN, EX 120
  // 값 없음은 항상 맨 아래, 그 안에서는 점수 내림(E 점수 0 → D 점수 없음)
  assert.deepEqual(order(run('fee', 'asc')), ['A', 'F', EX_SID, 'C', 'B', 'E', 'D']);
  assert.deepEqual(order(run('fee', 'desc')), ['B', 'C', 'A', 'F', EX_SID, 'E', 'D']);
  // 동률(120)은 점수 내림: A(10) → F(3) → EX(0)
  const asc = run('fee', 'asc').items;
  assert.deepEqual(asc.slice(0, 3).map((it) => it.fee), [120, 120, 120]);
  assert.deepEqual(asc.slice(0, 3).map((it) => it.score), [10, 3, 0]);
});

test('현재 EX: 엑잘티드 오브 시세로 환산 (DIV 기준, DIV 없으면 CH 기준)', () => {
  const res = run('lastEx', 'asc');
  const ex = Object.fromEntries(res.items.map((it) => [it.sid, it.lastEx]));
  assert.equal(ex['A'], 4 / 0.0025);       // 1600
  assert.equal(ex['B'], 10 / 0.0025);      // 4000
  assert.equal(ex['C'], 0.5 / 0.0025);     // 200 (CH 없음 → DIV 기준)
  assert.equal(ex['D'], 30 / 0.05);        // 600 (DIV 없음 → CH 기준 폴백)
  assert.equal(ex['F'], 1 / 0.0025);       // 400
  assert.equal(ex[EX_SID], 1);             // 엑잘티드 오브 자체는 1 EX
  assert.equal(ex['E'], null);             // NaN → 값 없음
});

test('현재 EX: 오름차순/내림차순 + 값 없음은 항상 맨 아래', () => {
  assert.deepEqual(order(run('lastEx', 'asc')), [EX_SID, 'C', 'F', 'D', 'A', 'B', 'E']);
  assert.deepEqual(order(run('lastEx', 'desc')), ['B', 'A', 'D', 'F', 'C', EX_SID, 'E']);
  assert.equal(run('lastEx', 'desc').dir, 'desc');
  assert.equal(run('lastEx', 'asc').dir, 'asc');
});

test('현재 EX 행이 없는 파일이면 lastEx는 null (가짜 숫자 만들지 않음)', () => {
  const fx = buildFixture();
  fx.file.rows = fx.file.rows.filter((r) => r[0] !== EX_SID);
  const res = applyRanking(fx.file, {
    days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div',
    sort: 'lastEx', dir: 'asc', limit: 0, cat: '', showAll: 1,
  }, fx.ctx);
  assert.equal(res.items.length, 6);
  for (const it of res.items) assert.equal(it.lastEx, null);
});

test('방향 기본값은 내림차순 — dir 이 없거나 asc 가 아니면 desc', () => {
  assert.equal(run('fee', undefined).dir, 'desc');
  assert.equal(run('fee', 'ASC').dir, 'asc');
  assert.equal(run('fee', 'bogus').dir, 'desc');
  const res = run('fee', undefined);
  assert.deepEqual(order(res), ['B', 'C', 'A', 'F', EX_SID, 'E', 'D']);
});

test('기존 정렬 유지: 점수 내림(방향 무시) · pb72 오름 고정', () => {
  const sc = run('score', 'asc');
  assert.equal(sc.dir, 'desc');
  // score: A10, B5, F3, C1, E0, EX0, D null → 점수 내림, 동률(0)은 원본 순서(EX가 E보다 앞)
  assert.deepEqual(order(sc), ['A', 'B', 'F', 'C', EX_SID, 'E', 'D']);

  const pb = run('pb72', 'desc');
  assert.equal(pb.dir, 'asc');
  // pb72: D -50, A -20, B -5, F 0, C null, E NaN, EX null → 깊게 눌린 순(오름), 없음은 맨 아래
  const ids = order(pb);
  assert.deepEqual(ids.slice(0, 4), ['D', 'A', 'B', 'F']);
  assert.deepEqual(ids.slice(4).sort(), ['C', EX_SID, 'E'].sort());
});

test('전체 표시(showAll)가 아닌 기본 필터 경로에서도 lastEx가 채워진다', () => {
  const fx = buildFixture();
  const res = applyRanking(fx.file, {
    days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div',
    sort: 'lastEx', dir: 'desc', limit: 0, cat: '', showAll: 0,
  }, fx.ctx);
  const ex = Object.fromEntries(res.items.map((it) => [it.sid, it.lastEx]));
  assert.equal(ex['A'], 4 / 0.0025);
  assert.equal(ex['D'], 30 / 0.05);
  assert.equal(ex['E'], null);
  assert.equal(res.dir, 'desc');
});

// ---------------------------------------------------------------- CH→DIV 괴리 · 1만G당 효율 · 스캘핑 필터
const RATE_CH = 17.820923470190493;   // 2027-01-02 21:07 KST meta.json rateCh
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= (eps || 1e-6), `${a} ≈ ${b}`);

/* 괴리 테스트용 픽스처 — rateCh 17.82092347019
 * FLUX : DIV 0.09331 × RATE = 1.66287 CH vs CH 1.074 → +54.82% / +0.5889 CH / fee 1500 → 1만G당 +3.93카
 * POS  : DIV 0.5 × RATE = 8.91046 CH vs CH 8.386 → +6.25% / fee 1000
 * NEG  : DIV 1 × RATE = 17.82092 CH vs CH 20 → -10.90% / fee 1000
 * NOFEE: DIV 2 × RATE = 35.64185 CH vs CH 30 → +18.81% / fee 없음 → goldEff null
 * NOCH : DIV 2, CH 없음 → gapPct null · goldEff null
 */
function gapFixture() {
  const defs = [
    { sid: 'FLUX', ko: '치직대는 유동체', en: 'Crackling Flux', fee: 1500, lastDiv: 0.09331, lastCh: 1.074, score: 0 },
    { sid: 'POS', ko: '플러스', en: 'Pos', fee: 1000, lastDiv: 0.5, lastCh: 8.386, score: 1 },
    { sid: 'NEG', ko: '마이너스', en: 'Neg', fee: 1000, lastDiv: 1, lastCh: 20, score: 2 },
    { sid: 'NOFEE', ko: '수수료없음', en: 'NoFee', fee: null, lastDiv: 2, lastCh: 30, score: 3 },
    { sid: 'NOCH', ko: 'CH없음', en: 'NoCh', fee: 100, lastDiv: 2, lastCh: null, score: 4 },
  ];
  const bySid = {};
  const rows = defs.map((d) => {
    bySid[d.sid] = { id: d.sid, sid: d.sid, ko: d.ko, en: d.en, fee: d.fee, cat: '화폐' };
    return mkRow(d.sid, d);
  });
  const file = {
    days: 7, windowStart: 0, windowEnd: 3600, minPts: 1, spanDays: 7, distinctHours: 10,
    totalRows: rows.length, cols: COLS, rows: rows,
  };
  return { file: file, ctx: { bySid: bySid, rateCh: RATE_CH } };
}

function gapRun(sort, dir, opts) {
  const fx = gapFixture();
  const p = Object.assign({
    days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div',
    sort: sort, dir: dir, limit: 0, cat: '', showAll: 1,
  }, opts || {});
  return applyRanking(fx.file, p, fx.ctx);
}

test('gapPct · goldEff 가 RANK_SORTS·TOGGLE_SORTS에 등록돼 있고 순수 함수가 공개돼 있다', () => {
  for (const k of ['gapPct', 'goldEff']) {
    assert.ok(RANK_SORTS.includes(k), 'RANK_SORTS 에 ' + k);
    assert.ok(TOGGLE_SORTS.includes(k), 'TOGGLE_SORTS 에 ' + k);
  }
  assert.equal(typeof chDivGap, 'function');
  assert.equal(typeof goldEff, 'function');
  assert.equal(typeof scalpPass, 'function');
  assert.deepEqual(SCALP, { minCh: 0.3, minVolChPerHour: 500, minVolDPerHour: 40 });
});

test('chDivGap(): 치직대는 유동체 수치 — DIV 0.09331 × 17.8209 vs CH 1.074 → +54.8%', () => {
  const g = chDivGap(0.09331, 1.074, RATE_CH);
  near(g.divInCh, 0.09331 * RATE_CH, 1e-9);
  near(g.gapCh, 0.09331 * RATE_CH - 1.074, 1e-9);
  near(g.gapPct, 54.82, 0.05);
  // 실제 랭킹 파일 값 그대로: lastDiv 0.09331 · lastCh 1.074 · rateCh 17.820923470190493
  near(g.gapPct, ((0.09331 * RATE_CH - 1.074) / 1.074) * 100, 1e-9);
  // 음수 괴리: DIV 환산이 CH 보다 낮으면 음수
  const neg = chDivGap(1, 20, RATE_CH);
  near(neg.gapCh, RATE_CH - 20, 1e-9);
  near(neg.gapPct, ((RATE_CH - 20) / 20) * 100, 1e-9);
  assert.ok(neg.gapPct < 0);
});

test('chDivGap(): 값 없음(null·0·NaN·음수)·환율 없음은 null', () => {
  for (const args of [[null, 1, RATE_CH], [1, null, RATE_CH], [0, 1, RATE_CH], [1, 0, RATE_CH],
    [NaN, 1, RATE_CH], [1, NaN, RATE_CH], [1, 1, null], [1, 1, 0], [-1, 1, RATE_CH], [1, 1, NaN]]) {
    assert.equal(chDivGap(args[0], args[1], args[2]), null, JSON.stringify(args));
  }
});

test('goldEff(): 개당 차익(CH) ÷ 수수료 × 10,000 · 수수료 없으면 null', () => {
  near(goldEff(0.58887, 1500), 3.9258, 1e-3);         // 치직대는 유동체 → 1만G당 +3.9카
  near(goldEff(0.58887, 1500), (0.58887 / 1500) * 10000, 1e-9);
  near(goldEff(-2.17908, 1000), -21.7908, 1e-3);        // 음수 괴리는 음수 효율
  assert.equal(goldEff(0.5, null), null);               // 수수료 없음 → -
  assert.equal(goldEff(0.5, undefined), null);
  assert.equal(goldEff(0.5, 0), null);
  assert.equal(goldEff(0.5, NaN), null);
  assert.equal(goldEff(null, 1500), null);
  // 수수료 1 미만은 1로 보정 (0으로 나눔 방지)
  near(goldEff(1, 0.5), 10000, 1e-9);
});

test('applyRanking: 모든 행에 gapPct·gapCh·goldEff가 붙는다 (환율은 ctx → p 순)', () => {
  const res = gapRun('score', 'desc');
  const by = Object.fromEntries(res.items.map((it) => [it.sid, it]));
  near(by.FLUX.gapPct, 54.82, 0.05);
  near(by.FLUX.goldEff, 3.9258, 1e-3);
  near(by.POS.gapPct, 6.254, 0.01);
  near(by.NEG.gapPct, -10.895, 0.01);
  near(by.NOFEE.gapPct, 18.806, 0.01);
  assert.equal(by.NOFEE.goldEff, null);
  assert.equal(by.NOCH.gapPct, null);
  assert.equal(by.NOCH.goldEff, null);
  assert.equal(res.rateCh, RATE_CH);
  // p.rateCh 가 ctx.rateCh 보다 우선
  const res2 = gapRun('score', 'desc', { rateCh: 10 });
  const flux2 = res2.items.find((it) => it.sid === 'FLUX');
  near(flux2.gapPct, ((0.09331 * 10 - 1.074) / 1.074) * 100, 1e-9);
  // 환율이 어디에도 없으면 괴리는 전부 null (가짜 숫자를 만들지 않는다)
  const fx = gapFixture();
  delete fx.ctx.rateCh;
  const res3 = applyRanking(fx.file, {
    days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div', sort: 'gapPct', dir: 'desc', limit: 0, cat: '', showAll: 1,
  }, fx.ctx);
  assert.equal(res3.rateCh, null);
  for (const it of res3.items) assert.equal(it.gapPct, null);
});

test('CH→DIV 괴리 정렬: 내림차순 ▼ / 오름차순 ▲ 토글, 값 없음(null)은 어느 방향에서도 맨 아래', () => {
  const desc = gapRun('gapPct', 'desc');
  assert.equal(desc.dir, 'desc');
  assert.deepEqual(desc.items.map((it) => it.sid), ['FLUX', 'NOFEE', 'POS', 'NEG', 'NOCH']);
  const asc = gapRun('gapPct', 'asc');
  assert.equal(asc.dir, 'asc');
  assert.deepEqual(asc.items.map((it) => it.sid), ['NEG', 'POS', 'NOFEE', 'FLUX', 'NOCH']);
  // 방향 인자가 없으면 내림차순 기본
  assert.equal(gapRun('gapPct', undefined).dir, 'desc');
  assert.deepEqual(gapRun('gapPct', undefined).items.map((it) => it.sid), ['FLUX', 'NOFEE', 'POS', 'NEG', 'NOCH']);
});

test('1만G당 효율 정렬: 내림차순 ▼ / 오름차순 ▲ 토글, 수수료 없는 행은 맨 아래', () => {
  const desc = gapRun('goldEff', 'desc');
  assert.equal(desc.dir, 'desc');
  assert.deepEqual(desc.items.slice(0, 3).map((it) => it.sid), ['POS', 'FLUX', 'NEG']);
  assert.deepEqual(desc.items.slice(3).map((it) => it.sid).sort(), ['NOCH', 'NOFEE'].sort());
  const asc = gapRun('goldEff', 'asc');
  assert.equal(asc.dir, 'asc');
  assert.deepEqual(asc.items.slice(0, 3).map((it) => it.sid), ['NEG', 'FLUX', 'POS']);
  assert.deepEqual(asc.items.slice(3).map((it) => it.sid).sort(), ['NOCH', 'NOFEE'].sort());
});

test('⚡ 스캘핑 필터: CH가 ≥0.3 · 시간당 환산 CH ≥500 · DIV ≥40 — 경계값 포함, 값 없음 제외', () => {
  // 일평균(per day) 기준 임계값 = 500×24 = 12,000 CH · 40×24 = 960 D
  assert.equal(scalpPass(0.3, 960, 12000), true);     // 경계값 모두 통과
  assert.equal(scalpPass(0.29, 960, 12000), false);    // CH가 0.3 미만
  assert.equal(scalpPass(1, 959.9, 12000), false);     // DIV 일평균 40/h 미만
  assert.equal(scalpPass(1, 960, 11999), false);       // CH 일평균 500/h 미만
  assert.equal(scalpPass(null, 960, 12000), false);
  assert.equal(scalpPass(1, null, 12000), false);
  assert.equal(scalpPass(1, 960, null), false);

  const defs = [
    { sid: 'S1', ko: '통과1', fee: 1000, lastDiv: 0.1, lastCh: 1.0, volDPerDay: 960, volChPerDay: 12000 },
    { sid: 'S2', ko: '저가', fee: 1000, lastDiv: 0.1, lastCh: 0.29, volDPerDay: 5000, volChPerDay: 50000 },
    { sid: 'S3', ko: 'DIV부족', fee: 1000, lastDiv: 0.1, lastCh: 5, volDPerDay: 959, volChPerDay: 50000 },
    { sid: 'S4', ko: 'CH부족', fee: 1000, lastDiv: 0.1, lastCh: 5, volDPerDay: 5000, volChPerDay: 11999 },
    { sid: 'S5', ko: 'CH없음', fee: 1000, lastDiv: 0.1, lastCh: null, volDPerDay: 5000, volChPerDay: 50000 },
    { sid: 'S6', ko: '통과2', fee: 1000, lastDiv: 0.1, lastCh: 100, volDPerDay: 2000, volChPerDay: 20000 },
  ];
  const bySid = {};
  const rows = defs.map((d) => {
    bySid[d.sid] = { id: d.sid, sid: d.sid, ko: d.ko, en: d.sid, fee: d.fee, cat: '화폐' };
    return mkRow(d.sid, d);
  });
  const file = { days: 7, windowStart: 0, windowEnd: 3600, minPts: 1, spanDays: 7, distinctHours: 10, totalRows: rows.length, cols: COLS, rows: rows };
  const ctx = { bySid: bySid, rateCh: RATE_CH };

  // 기본값(OFF) = 전체 표시
  const all = applyRanking(file, { days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div', sort: 'gapPct', dir: 'desc', limit: 0, cat: '', showAll: 1 }, ctx);
  assert.equal(all.scalp, false);
  assert.deepEqual(all.items.map((it) => it.sid).sort(), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);

  // showAll 경로에서 필터 ON
  const on = applyRanking(file, { days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div', sort: 'gapPct', dir: 'desc', limit: 0, cat: '', showAll: 1, scalp: 1 }, ctx);
  assert.equal(on.scalp, true);
  assert.deepEqual(on.items.map((it) => it.sid).sort(), ['S1', 'S6']);

  // 기본 필터 경로(showAll=0)에서도 동일하게 걸러진다
  const on2 = applyRanking(file, { days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div', sort: 'gapPct', dir: 'desc', limit: 0, cat: '', showAll: 0, scalp: 1 }, ctx);
  assert.deepEqual(on2.items.map((it) => it.sid).sort(), ['S1', 'S6']);
  const off2 = applyRanking(file, { days: 7, minVolD: 0, bothUp: 0, pullback: 0, pbBase: 'div', sort: 'gapPct', dir: 'desc', limit: 0, cat: '', showAll: 0, scalp: 0 }, ctx);
  assert.deepEqual(off2.items.map((it) => it.sid).sort(), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);
});

test("랭킹 표시 제한: '전체' 탭 기본값 limit 0 = 무제한(조건 충족 132개 전량), 양수일 때만 상위 limit개", () => {
  const N = 132;
  const bySid = {};
  const rows = [];
  for (let i = 0; i < N; i++) {
    const sid = 'U' + i;
    bySid[sid] = { id: sid, sid: sid, ko: '후보' + i, en: sid, fee: 1000, cat: '화폐' };
    rows.push(mkRow(sid, { lastDiv: 1, lastCh: 10, pb72Div: -10, divChg: 1, chChg: 1, rawDivChg: 1, rawChChg: 1, volDPerDay: 500 }));
  }
  const file = { days: 7, windowStart: 0, windowEnd: 3600, minPts: 1, spanDays: 7, distinctHours: 10, totalRows: rows.length, cols: COLS, rows: rows };
  const ctx = { bySid: bySid, rateCh: RATE_CH };
  const base = { days: 7, minVolD: 10, bothUp: 1, pullback: 0, pbBase: 'div', sort: 'gapPct', dir: 'desc', cat: '', showAll: 0 };

  // '전체' 탭 기본값은 limit 0(무제한)
  assert.equal(defaultsAll().limit, 0);

  // limit 0 → 조건 충족 전량
  const unlim = applyRanking(file, Object.assign({}, base, { limit: 0 }), ctx);
  assert.equal(unlim.matched, N);
  assert.equal(unlim.limit, 0);
  assert.equal(unlim.items.length, N);

  // limit 미지정(undefined·NaN) → 폴백 0 = 전량
  for (const lim of [undefined, null, 'abc', NaN]) {
    const r = applyRanking(file, Object.assign({}, base, { limit: lim }), ctx);
    assert.equal(r.limit, 0);
    assert.equal(r.items.length, N);
  }

  // 양수 limit → 그 개수만큼만 자른다
  const cut = applyRanking(file, Object.assign({}, base, { limit: 100 }), ctx);
  assert.equal(cut.limit, 100);
  assert.equal(cut.matched, N);
  assert.equal(cut.items.length, 100);
  const cut1 = applyRanking(file, Object.assign({}, base, { limit: 1 }), ctx);
  assert.equal(cut1.items.length, 1);
});
