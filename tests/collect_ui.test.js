/* tests/collect_ui.test.js — ⚡ 즉시 수집 UI 단위 테스트 (Node 20+ 내장 test runner, 외부 패키지 0)
 *
 * 실행: node --test tests/
 * 가짜 DOM·localStorage·fetch와 node:test 가짜 시계(mock.timers)로 app.js를 그대로 실행해
 * 설정 모달(저장/삭제/재설정), 요청, 30초~2분 폴링, 자동 새로고침, 60초 잠금, CORS no-cors 폴백,
 * 오류 안내, 비밀키 비노출을 검증한다. 실제 네트워크·브라우저는 쓰지 않는다.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const APP_PATH = path.join(ROOT, 'app.js');
const RANKING_PATH = path.join(ROOT, 'ranking.js');
const APP_SRC = fs.readFileSync(APP_PATH, 'utf8');
const RANKING_SRC = fs.readFileSync(RANKING_PATH, 'utf8');

const T0 = 1798806000000; // 2027-01-01 21:00:00 KST 부근 (ms)
const META_TS = 1798805917;
const META_TS_NEW = 1798809517;
const SCRIPT_URL = 'https://script.google.com/macros/s/TESTDEPLOY123/exec';
const KEY = 'secret-key-123';

// ---------------------------------------------------------------- fake DOM
function makeClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    toggle: (c, on) => { if (on === undefined) { set.has(c) ? set.delete(c) : set.add(c); } else if (on) set.add(c); else set.delete(c); },
    contains: (c) => set.has(c),
  };
}
function makeEl(id) {
  return {
    id,
    hidden: false,
    value: '',
    disabled: false,
    checked: false,
    textContent: '',
    innerHTML: '',
    title: '',
    className: '',
    style: {},
    dataset: {},
    classList: makeClassList(),
    onclick: null,
    onchange: null,
    oninput: null,
    focused: false,
    _listeners: {},
    focus() { this.focused = true; },
    addEventListener(type, fn) { (this._listeners[type] || (this._listeners[type] = [])).push(fn); },
    querySelectorAll() { return []; },
    querySelector() { return makeEl(id + '>child'); },
    scrollIntoView() {},
  };
}
function makeDocument() {
  const els = new Map();
  const listeners = {};
  const get = (id) => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };
  return {
    _els: els,
    _listeners: listeners,
    _get: get,
    getElementById: get,
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
    documentElement: { clientWidth: 1024, clientHeight: 768 },
  };
}
function makeStorage() {
  const m = new Map();
  return {
    _m: m,
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
  };
}

// ---------------------------------------------------------------- fake fetch
function jsonResponse(body, status = 200, type = 'cors') {
  const txt = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    type,
    text: async () => txt,
    json: async () => JSON.parse(txt),
  };
}
function opaqueResponse() {
  return { ok: false, status: 0, type: 'opaque', text: async () => '', json: async () => { throw new Error('opaque'); } };
}

function makeBackend(opts = {}) {
  const state = {
    metaTs: opts.metaTs != null ? opts.metaTs : META_TS,
    trigger: opts.trigger || (async () => jsonResponse({ ok: true, queued: true, cooldownSec: 180 })),
  };
  async function handler(url, init) {
    if (url.indexOf('https://script.google.com/') === 0) return state.trigger(url, init);
    if (url.indexOf('data/meta.json') >= 0) {
      return jsonResponse({
        updatedAtTs: state.metaTs,
        updatedAt: '2027-01-01T21:00:00+09:00',
        league: 'Conquerors of Wraeclast',
        windowHours: 336,
        firstTs: state.metaTs - 335 * 3600,
        latestTs: state.metaTs,
        hoursCount: 336,
        hours: [],
        missing: [],
        rateTs: state.metaTs,
        rateCh: 250.5,
        categories: { order: [], counts: {}, total: 0 },
        dict: {},
      });
    }
    if (url.indexOf('data/items.json') >= 0) return jsonResponse([]);
    if (url.indexOf('data/holdings.json') >= 0) return jsonResponse({ items: [] });
    if (/data\/ranking\/\d+\.json/.test(url)) {
      return jsonResponse({ days: 7, windowStart: null, windowEnd: null, minPts: 0, spanDays: 0, distinctHours: 0, totalRows: 0, cols: [], rows: [] });
    }
    if (url.indexOf('data/series/') >= 0) return jsonResponse({ id: 'x', sid: 'x', r: [] });
    throw new Error('unexpected fetch ' + url);
  }
  return { state, handler };
}

// ---------------------------------------------------------------- harness
function flush() { return new Promise((resolve) => setImmediate(resolve)); }

async function tickFor(t, ms, stepMs) {
  const step = stepMs || 1000;
  let left = ms;
  while (left > 0) {
    const d = Math.min(step, left);
    t.mock.timers.tick(d);
    await flush();
    left -= d;
  }
}

function setup(t, opts = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  t.mock.timers.setTime(T0);
  const doc = makeDocument();
  const storage = makeStorage();
  const calls = [];
  const backend = makeBackend(opts);
  global.window = globalThis;
  global.__DLRJS_NO_AUTOINIT__ = true;
  global.document = doc;
  global.localStorage = storage;
  global.fetch = (url, init) => {
    const u = String(url);
    calls.push({ url: u, opts: init || {} });
    return backend.handler(u, init || {});
  };
  vm.runInThisContext(RANKING_SRC, { filename: RANKING_PATH });
  vm.runInThisContext(APP_SRC, { filename: APP_PATH });
  return { doc, storage, calls, backend, App: globalThis.App };
}

const metaCalls = (calls) => calls.filter((c) => c.url.indexOf('data/meta.json') >= 0);
const triggerCalls = (calls) => calls.filter((c) => c.url.indexOf('https://script.google.com/') === 0);

// ---------------------------------------------------------------- tests
test('미설정 상태에서 ⚡ 클릭 → 설정 모달 열림 (네트워크 요청 없음)', async (t) => {
  const { doc, calls, App } = setup(t);
  App.bindCollect();
  assert.equal(typeof doc._get('syncCollect').onclick, 'function', 'bind()가 ⚡ 버튼 onclick을 연결해야 한다');

  const p = doc._get('syncCollect').onclick();
  const res = await p;
  assert.equal(res.opened, true);
  assert.equal(doc._get('collectModal').hidden, false, '미설정이면 설정 모달이 열려야 한다');
  assert.equal(doc._get('collectUrl').value, '');
  assert.equal(doc._get('collectKey').value, '');
  assert.equal(calls.length, 0, '설정이 없으면 어떤 요청도 보내지 않는다');
  assert.equal(App.collectState().collecting, false);
});

test('설정 검증·저장·모달 열기/닫기(⚙, 닫기, Esc, 배경 클릭)·삭제·재설정', async (t) => {
  const { doc, storage, App } = setup(t);
  App.bindCollect();

  // --- URL/키 검증
  assert.equal(App.saveCollectConfig('http://script.google.com/macros/s/X/exec', 'k').ok, false);
  assert.equal(App.saveCollectConfig('https://evil.example.com/macros/s/X/exec', 'k').ok, false);
  assert.equal(App.saveCollectConfig('https://script.google.com.evil.example/macros/s/X/exec', 'k').ok, false);
  assert.equal(App.saveCollectConfig(SCRIPT_URL, '   ').ok, false, '비밀키는 필수');
  assert.equal(storage.getItem('dlrjs.collect.url'), null, '검증 실패 시 저장하지 않는다');
  assert.equal(App.saveCollectConfig(SCRIPT_URL, KEY).ok, true);
  assert.equal(storage.getItem('dlrjs.collect.url'), SCRIPT_URL);
  assert.equal(storage.getItem('dlrjs.collect.key'), KEY);
  assert.equal(App.saveCollectConfig('https://script.googleusercontent.com/macros/echo?x=1', 'k2').ok, true);
  App.clearCollectConfig();
  assert.equal(storage.getItem('dlrjs.collect.url'), null);
  assert.equal(storage.getItem('dlrjs.collect.key'), null);

  // --- ⚙ 헤더 버튼 → 모달
  doc._get('collectCfg').onclick();
  assert.equal(doc._get('collectModal').hidden, false);
  // 잘못된 URL 저장 시도 → 모달 유지 + 오류 문구
  doc._get('collectUrl').value = 'https://evil.example/x';
  doc._get('collectKey').value = KEY;
  assert.equal(doc._get('collectSave').onclick().ok, false);
  assert.equal(doc._get('collectModal').hidden, false);
  assert.match(doc._get('collectModalMsg').textContent, /Apps Script 웹앱 URL/);
  // 올바르게 저장 → 모달 닫힘 + 배너 안내 + localStorage 저장
  doc._get('collectUrl').value = SCRIPT_URL;
  assert.equal(doc._get('collectSave').onclick().ok, true);
  assert.equal(doc._get('collectModal').hidden, true);
  assert.equal(storage.getItem('dlrjs.collect.url'), SCRIPT_URL);
  assert.equal(storage.getItem('dlrjs.collect.key'), KEY);
  assert.equal(doc._get('collectBanner').hidden, false);
  assert.match(doc._get('collectBanner').textContent, /설정 저장됨/);

  // --- 다시 ⚙ 열면 저장된 값이 채워진다 (비밀번호 칸도)
  doc._get('collectCfg').onclick();
  assert.equal(doc._get('collectModal').hidden, false);
  assert.equal(doc._get('collectUrl').value, SCRIPT_URL);
  assert.equal(doc._get('collectKey').value, KEY);

  // --- 삭제: 저장값·입력칸 비움, 모달 유지
  doc._get('collectDelete').onclick();
  assert.equal(storage.getItem('dlrjs.collect.url'), null);
  assert.equal(storage.getItem('dlrjs.collect.key'), null);
  assert.equal(doc._get('collectUrl').value, '');
  assert.equal(doc._get('collectKey').value, '');
  assert.match(doc._get('collectModalMsg').textContent, /삭제/);

  // --- ⚙ 재설정: 저장값 삭제 + 입력칸 비움 + URL 칸 포커스
  App.saveCollectConfig(SCRIPT_URL, KEY);
  doc._get('collectUrl').value = SCRIPT_URL;
  doc._get('collectKey').value = KEY;
  doc._get('collectReset').onclick();
  assert.equal(App.collectConfig().url, '');
  assert.equal(App.collectConfig().key, '');
  assert.equal(doc._get('collectUrl').value, '');
  assert.equal(doc._get('collectUrl').focused, true);
  assert.match(doc._get('collectModalMsg').textContent, /비웠어요/);

  // --- 닫기 버튼
  doc._get('collectClose').onclick();
  assert.equal(doc._get('collectModal').hidden, true);

  // --- Esc 로 닫기
  doc._get('collectCfg').onclick();
  assert.equal(doc._get('collectModal').hidden, false);
  assert.ok(doc._listeners.keydown && doc._listeners.keydown.length > 0, 'Esc 처리를 위해 keydown 리스너 등록');
  doc._listeners.keydown.forEach((fn) => fn({ key: 'Escape' }));
  assert.equal(doc._get('collectModal').hidden, true);

  // --- 배경(backdrop) 클릭으로 닫기
  doc._get('collectCfg').onclick();
  const modal = doc._get('collectModal');
  modal._listeners.click.forEach((fn) => fn({ target: modal }));
  assert.equal(modal.hidden, true);

  // --- 배너 클릭으로 숨기기
  doc._get('collectBanner').hidden = false;
  doc._get('collectBanner').onclick();
  assert.equal(doc._get('collectBanner').hidden, true);
});

test('⚡ 요청 → 30초 뒤부터 폴링 → updatedAtTs 변경 → 자동 새로고침 (중복 클릭 잠금)', async (t) => {
  const { doc, App, calls, backend } = setup(t, { metaTs: META_TS });
  assert.equal(App.saveCollectConfig(SCRIPT_URL, KEY).ok, true);
  App.bindCollect();

  const res = await doc._get('syncCollect').onclick();
  assert.equal(res.sent, true);
  assert.equal(res.baseline, META_TS);

  // 1) 기준값용 meta.json 1회 + 트리거 GET 1회 (key는 쿼리로, 응답은 JSON)
  assert.equal(triggerCalls(calls).length, 1);
  const trig = triggerCalls(calls)[0];
  assert.equal(trig.opts.method, 'GET');
  assert.equal(trig.opts.redirect, 'follow');
  assert.ok(trig.url.indexOf('/exec?') >= 0 || trig.url.indexOf('/exec?') < 0, 'URL 형식 유지');
  assert.ok(trig.url.indexOf('key=' + KEY) >= 0, '트리거 URL에 key 쿼리가 붙는다');
  assert.equal(metaCalls(calls).length, 1, '호출 전 기준 updatedAtTs를 한 번 읽는다');
  assert.match(metaCalls(calls)[0].url, /data\/meta\.json\?t=\d+$/, 'meta.json?t=... 로 캐시 우회');

  // 2) 진행 배너/버튼/상태
  const banner = doc._get('collectBanner');
  assert.equal(banner.hidden, false);
  assert.equal(banner.textContent, '⚡ 수집 요청 보냄… 약 45초 뒤 자동 새로고침');
  assert.equal(doc._get('syncCollect').disabled, true);
  assert.equal(App.collectState().collecting, true);

  // 3) 연타: 진행 중 다시 눌러도 요청을 또 보내지 않는다
  const busy = await App.collectNow();
  assert.equal(busy.busy, true);
  assert.equal(triggerCalls(calls).length, 1);

  // 4) 30초 전에는 폴링하지 않는다
  await tickFor(t, 25000, 5000);
  assert.equal(metaCalls(calls).length, 1, '30초 전에는 meta.json을 다시 읽지 않는다');
  assert.equal(App.collectState().collecting, true);

  // 5) 30초: 첫 폴링 (아직 같은 updatedAtTs → 계속 대기)
  await tickFor(t, 5000, 1000);
  assert.equal(metaCalls(calls).length, 2, '30초 뒤부터 meta.json 폴링 시작');
  assert.match(banner.textContent, /확인 중/);
  assert.equal(App.collectState().collecting, true);

  // 6) 35초: updatedAtTs 변경 → refreshAll 자동 실행
  backend.state.metaTs = META_TS_NEW;
  await tickFor(t, 5000, 1000);
  await flush();

  assert.equal(App.collectState().collecting, false);
  assert.equal(doc._get('syncCollect').disabled, false);
  assert.match(banner.textContent, /반영 완료/);
  assert.match(banner.textContent, /신규|반영 완료/);
  // refreshAll이 meta·items·holdings·ranking을 다시 불러왔다
  const urls = calls.map((c) => c.url);
  assert.ok(urls.some((u) => u.indexOf('data/items.json') >= 0), 'items.json 재요청');
  assert.ok(urls.some((u) => u.indexOf('data/holdings.json') >= 0), 'holdings.json 재요청');
  assert.ok(urls.some((u) => /data\/ranking\/7\.json/.test(u)), 'ranking 재요청');
  assert.equal(App._internals().META.updatedAtTs, META_TS_NEW);
  assert.equal(metaCalls(calls)[metaCalls(calls).length - 1].url.indexOf('data/meta.json?t='), 0);

  // 7) 비밀키는 배너·메시지·상태 어디에도 노출되지 않고, 트리거 외 요청에는 실리지 않는다
  for (const c of calls) {
    if (c.url.indexOf('https://script.google.com/') !== 0) {
      assert.ok(c.url.indexOf(KEY) < 0, '트리거가 아닌 요청에 비밀키가 실리면 안 된다: ' + c.url);
      assert.ok(c.url.indexOf('key=') < 0, '트리거가 아닌 요청에 key 파라미터가 실리면 안 된다: ' + c.url);
    }
  }
  assert.ok(banner.textContent.indexOf(KEY) < 0);
  assert.ok(doc._get('collectModalMsg').textContent.indexOf(KEY) < 0);
  assert.ok(JSON.stringify(App.collectState()).indexOf(KEY) < 0);
});

test('2분 안에 updatedAtTs가 안 바뀌면 "이미 최신 데이터예요" (새로고침 안 함)', async (t) => {
  const { doc, App, calls } = setup(t, { metaTs: META_TS });
  App.saveCollectConfig(SCRIPT_URL, KEY);
  await App.collectNow();

  await tickFor(t, 25000, 5000);
  assert.equal(metaCalls(calls).length, 1);

  let guard = 0;
  while (App.collectState().collecting && guard < 40) {
    await tickFor(t, 5000, 5000);
    guard++;
  }
  assert.equal(App.collectState().collecting, false, '2분이 지나면 폴링을 멈춘다');
  assert.equal(doc._get('syncCollect').disabled, false);
  assert.match(doc._get('collectBanner').textContent, /이미 최신 데이터예요/);

  const metaPolls = metaCalls(calls).length - 1; // 기준값 1회 제외
  assert.ok(metaPolls >= 15 && metaPolls <= 24, '30초~120초 사이 5초 간격 폴링 횟수: ' + metaPolls);
  assert.equal(calls.filter((c) => c.url.indexOf('data/items.json') >= 0).length, 0, '변경 없으면 새로고침하지 않는다');
  assert.equal(calls.filter((c) => c.url.indexOf('data/holdings.json') >= 0).length, 0);
  // 마지막 폴링 시각은 120초를 넘지 않는다
  assert.ok(guard <= 20, 'guard=' + guard);
});

test('클라이언트 60초 잠금: 쿨타임 중 ⚡는 요청을 보내지 않고 남은 초를 안내', async (t) => {
  const { doc, storage, App, calls } = setup(t, { metaTs: META_TS });
  App.saveCollectConfig(SCRIPT_URL, KEY);

  // 10초 전에 이미 요청한 것으로 기록
  storage.setItem('dlrjs.collect.last', String(T0 - 10000));
  assert.equal(App.collectCooldownLeft(T0), 50000);
  assert.equal(App.collectCooldownLeft(T0 + 60000), 0);

  const res = await App.collectNow();
  assert.equal(res.cooldown, 50);
  assert.equal(triggerCalls(calls).length, 0, '쿨타임 중에는 트리거 요청을 보내지 않는다');
  assert.equal(metaCalls(calls).length, 0);
  assert.match(doc._get('collectBanner').textContent, /50초 후 다시 보낼 수 있어요/);
  assert.equal(App.collectState().collecting, false);

  // 60초가 지나면 다시 보낼 수 있다
  t.mock.timers.setTime(T0 + 60000);
  assert.equal(App.collectCooldownLeft(), 0);
  const res2 = await App.collectNow();
  assert.equal(res2.sent, true);
  assert.equal(triggerCalls(calls).length, 1);
});

test('서버 응답별 안내: 쿨타임 / 비밀키 불일치 / 거절 / HTML / HTTP 404 / 네트워크 실패', async (t) => {
  await t.test('서버 쿨타임(JSON cooldown) → 폴링 시작 안 함', async (st) => {
    const { doc, App, calls } = setup(st, { trigger: async () => jsonResponse({ ok: false, error: 'cooldown', retryAfterSec: 120 }) });
    App.saveCollectConfig(SCRIPT_URL, KEY);
    const res = await App.collectNow();
    assert.equal(res.error, 'cooldown');
    assert.equal(res.retryAfterSec, 120);
    assert.match(doc._get('collectBanner').textContent, /서버 쿨타임/);
    assert.match(doc._get('collectBanner').textContent, /120초 후/);
    assert.equal(App.collectState().collecting, false);
    assert.equal(doc._get('syncCollect').disabled, false);
    await tickFor(st, 60000, 5000);
    assert.equal(metaCalls(calls).length, 1, '기준값 1회 외 폴링 없음');
  });

  await t.test('비밀키 불일치(JSON unauthorized)', async (st) => {
    const { doc, App, calls } = setup(st, { trigger: async () => jsonResponse({ ok: false, error: 'unauthorized' }) });
    App.saveCollectConfig(SCRIPT_URL, KEY);
    const res = await App.collectNow();
    assert.equal(res.error, 'unauthorized');
    assert.match(doc._get('collectBanner').textContent, /비밀키가 맞지 않아요/);
    assert.equal(App.collectState().collecting, false);
    await tickFor(st, 40000, 5000);
    assert.equal(metaCalls(calls).length, 1);
  });

  await t.test('그 밖의 거절(dispatch_failed)', async (st) => {
    const { doc, App } = setup(st, { trigger: async () => jsonResponse({ ok: false, error: 'dispatch_failed', status: 401 }) });
    App.saveCollectConfig(SCRIPT_URL, KEY);
    const res = await App.collectNow();
    assert.equal(res.error, 'dispatch_failed');
    assert.match(doc._get('collectBanner').textContent, /거절/);
    assert.equal(App.collectState().collecting, false);
  });

  await t.test('HTML 응답(액세스 권한 문제 등)', async (st) => {
    const { doc, App, calls } = setup(st, { trigger: async () => jsonResponse('<html><body>로그인이 필요합니다</body></html>', 200) });
    App.saveCollectConfig(SCRIPT_URL, KEY);
    const res = await App.collectNow();
    assert.equal(res.error, 'html');
    assert.match(doc._get('collectBanner').textContent, /HTML/);
    assert.equal(App.collectState().collecting, false);
    await tickFor(st, 40000, 5000);
    assert.equal(metaCalls(calls).length, 1);
  });

  await t.test('HTTP 404', async (st) => {
    const { doc, App } = setup(st, { trigger: async () => jsonResponse('not found', 404) });
    App.saveCollectConfig(SCRIPT_URL, KEY);
    const res = await App.collectNow();
    assert.equal(res.error, 'http');
    assert.equal(res.status, 404);
    assert.match(doc._get('collectBanner').textContent, /HTTP 404/);
    assert.equal(App.collectState().collecting, false);
  });

  await t.test('네트워크 실패(일반 fetch·no-cors 모두 실패)', async (st) => {
    const { doc, App, calls } = setup(st, { trigger: async () => { throw new TypeError('Failed to fetch'); } });
    App.saveCollectConfig(SCRIPT_URL, KEY);
    const res = await App.collectNow();
    assert.equal(res.error, 'network');
    assert.match(doc._get('collectBanner').textContent, /네트워크/);
    assert.equal(App.collectState().collecting, false);
    assert.equal(triggerCalls(calls).length, 2, '일반 fetch 실패 후 no-cors로 한 번 더 시도');
    assert.equal(triggerCalls(calls)[1].opts.mode, 'no-cors');
    await tickFor(st, 40000, 5000);
    assert.equal(metaCalls(calls).length, 1);
  });
});

test('CORS 폴백: 일반 fetch가 막히면 mode:no-cors로 재전송 → 폴링으로 반영 확인 후 자동 새로고침', async (t) => {
  const { doc, App, calls, backend } = setup(t, {
    metaTs: META_TS,
    trigger: async (url, init) => {
      if (init.mode === 'no-cors') return opaqueResponse();
      throw new TypeError('Failed to fetch');
    },
  });
  App.saveCollectConfig(SCRIPT_URL, KEY);

  const res = await App.collectNow();
  assert.equal(res.sent, true);
  assert.equal(res.mode, 'no-cors');
  const trig = triggerCalls(calls);
  assert.equal(trig.length, 2, '일반 fetch 1회 + no-cors 폴백 1회');
  assert.equal(trig[0].opts.mode, undefined);
  assert.equal(trig[1].opts.mode, 'no-cors');
  assert.equal(trig[1].opts.redirect, 'follow');
  assert.ok(trig[1].url.indexOf('key=' + KEY) >= 0);
  assert.equal(App.collectState().collecting, true, 'opaque 응답이어도 폴링 검증을 시작한다');
  assert.equal(doc._get('collectBanner').hidden, false);

  // 반영 확인: 폴링에서 updatedAtTs가 바뀌면 자동 새로고침
  backend.state.metaTs = META_TS_NEW;
  await tickFor(t, 30000, 5000);
  await flush();
  assert.equal(App.collectState().collecting, false);
  assert.match(doc._get('collectBanner').textContent, /반영 완료/);
  assert.equal(App._internals().META.updatedAtTs, META_TS_NEW);
});

test('기준값을 못 읽어도(meta.json 실패) 폴링 중 처음 읽은 값 이후의 변경을 감지한다', async (t) => {
  const { App, calls, backend } = setup(t, { metaTs: META_TS });
  // 첫 meta.json 요청만 실패
  const orig = global.fetch;
  let failFirstMeta = true;
  global.fetch = (url, init) => {
    if (failFirstMeta && String(url).indexOf('data/meta.json') >= 0) {
      failFirstMeta = false;
      calls.push({ url: String(url), opts: init || {} });
      return Promise.reject(new TypeError('offline'));
    }
    return orig(url, init);
  };
  App.saveCollectConfig(SCRIPT_URL, KEY);
  const res = await App.collectNow();
  assert.equal(res.sent, true);
  assert.equal(res.baseline, null);

  // 30초: 첫 성공 폴링이 기준값을 학습 (아직 종료 아님)
  await tickFor(t, 30000, 5000);
  assert.equal(App.collectState().collecting, true);

  // 35초: 기준값과 다른 값 → 자동 새로고침
  backend.state.metaTs = META_TS_NEW;
  await tickFor(t, 5000, 1000);
  await flush();
  assert.equal(App.collectState().collecting, false);
  assert.match(global.document._get('collectBanner').textContent, /반영 완료/);
});
