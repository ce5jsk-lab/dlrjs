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
const { applyRanking, RANK_SORTS, TOGGLE_SORTS } = globalThis.RankCore;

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
  r[15] = 100;
  r[16] = o.score !== undefined ? o.score : null;
  r[17] = o.rawDivChg !== undefined ? o.rawDivChg : 1;
  r[18] = o.rawChChg !== undefined ? o.rawChChg : 1;
  r[19] = o.rawVolD !== undefined ? o.rawVolD : 100;
  r[20] = 100;
  r[21] = 1;
  r[22] = 100;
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
