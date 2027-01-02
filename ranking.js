/* dlrjs — ranking core (pure, no DOM).
 * Applies the same filters/sorting/limit as price_chart.py compute_ranking(), using the
 * precomputed per-period rows in data/ranking/{days}.json.
 * Works in browsers and in the QuickJS parity tests (global RankCore).
 */
(function (root) {
  'use strict';

  var RANK_SORTS = ['score', 'div_chg', 'ch_chg', 'r2', 'mdd', 'pb72', 'vol',
                    'lastEx', 'lastDiv', 'lastCh', 'fee', 'gapPct', 'goldEff'];
  /* 오름차순(▲)/내림차순(▼) 토글을 지원하는 컬럼. 나머지는 기존처럼 고정 방향(점수 등 내림, pb72만 오름). */
  var TOGGLE_SORTS = ['lastEx', 'lastDiv', 'lastCh', 'fee', 'gapPct', 'goldEff'];
  /* ⚡ 스캘핑 필터 기준 — CH 평균가 ≥ 0.3 CH, 시간당 거래량 환산 CH ≥ 500·DIV ≥ 40.
   * data/ranking/*.json 에는 직전 1시간 거래량이 없어, 기간 일평균 거래량(volChPerDay·volDPerDay)을
   * 24로 나눈 시간당 환산값과 비교한다(임계값 = 시간당 기준 × 24). */
  var SCALP = { minCh: 0.3, minVolChPerHour: 500, minVolDPerHour: 40 };
  /* 엑잘티드 오브(Exalted Orb) — 1 EX의 DIV/CH 시세(마지막 관측값)를 이 행에서 읽어 현재 EX를 환산한다. */
  var EX_SID = 'CurrencyAddModToRare';

  function hasNum(v) {
    return v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && isFinite(Number(v));
  }
  function toNum(v) { return hasNum(v) ? Number(v) : null; }
  /* 현재 EX = 현재 DIV ÷ 엑잘티드 오브의 DIV 시세(1D→EX). DIV 시세가 없으면 CH 시세 기준으로 환산. */
  function exPrice(lastDiv, lastCh, exDiv, exCh) {
    var d = toNum(lastDiv), c = toNum(lastCh);
    if (d != null && d > 0 && exDiv != null && exDiv > 0) return d / exDiv;
    if (c != null && c > 0 && exCh != null && exCh > 0) return c / exCh;
    return null;
  }

  /* CH→DIV 괴리: DIV 시세를 현재 1D→CH 환율로 CH로 환산한 값과 CH 시세의 차이.
   *   divInCh = lastDiv × rateCh, gapCh = divInCh − lastCh, gapPct = gapCh ÷ lastCh × 100
   * lastDiv·lastCh·rateCh 중 하나라도 없거나 0 이하·NaN이면 null (정렬 시 항상 맨 아래). */
  function chDivGap(lastDiv, lastCh, rateCh) {
    var d = toNum(lastDiv), c = toNum(lastCh), r = toNum(rateCh);
    if (d == null || c == null || r == null || d <= 0 || c <= 0 || r <= 0) return null;
    var divInCh = d * r;
    var gapCh = divInCh - c;
    return { divInCh: divInCh, gapCh: gapCh, gapPct: (gapCh / c) * 100 };
  }
  /* 1만 골드당 효율(CH): 개당 차익(CH) ÷ 골드 수수료 × 10,000. 수수료가 없거나 0 이하이면 null. */
  function goldEff(gapCh, fee) {
    var g = toNum(gapCh), f = toNum(fee);
    if (g == null || f == null || f <= 0) return null;
    return (g / Math.max(f, 1)) * 10000;
  }
  /* ⚡ 스캘핑 필터: CH 평균가 ≥ 0.3 CH · 시간당 환산 거래량 CH ≥ 500 · DIV ≥ 40. 값이 없으면 통과하지 못한다. */
  function scalpPass(lastCh, volDPerDay, volChPerDay) {
    var c = toNum(lastCh), vd = toNum(volDPerDay), vc = toNum(volChPerDay);
    if (c == null || vd == null || vc == null) return false;
    return c >= SCALP.minCh && vd >= SCALP.minVolDPerHour * 24 && vc >= SCALP.minVolChPerHour * 24;
  }

  function normDays(d) {
    d = Number(d);
    return (d === 0 || d === 1 || d === 3 || d === 7) ? d : 7;
  }
  function flag(v) {
    if (v === true || v === 1) return 1;
    if (v === false || v === 0 || v === null || v === undefined) return 0;
    var s = String(v).trim().toLowerCase();
    return (s === '0' || s === 'false' || s === '') ? 0 : 1;
  }
  function normCat(c) {
    c = String(c == null ? '' : c).trim();
    if (c === '전체' || c === 'all' || c === 'ALL' || c === '*') return '';
    return c;
  }

  /* file: parsed data/ranking/{days}.json
   * p:    {days, minVolD, bothUp, pullback, pbBase, sort, limit, cat, showAll}
   * ctx:  {bySid: {sid: {id,ko,en,fee,cat}}}   (built from meta.dict + items.json)
   */
  function applyRanking(file, p, ctx) {
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    p = p || {};
    var days = normDays(p.days != null ? p.days : (file && file.days));
    var minVolD = Number(p.minVolD);
    if (!isFinite(minVolD) || minVolD < 0) minVolD = 0;
    var bothUp = flag(p.bothUp != null ? p.bothUp : 1);
    var pullback = flag(p.pullback != null ? p.pullback : 0);
    var showAll = flag(p.showAll != null ? p.showAll : 0);
    var scalp = flag(p.scalp != null ? p.scalp : 0);
    // CH→DIV 괴리 환산에 쓰는 1D→CH 환율: 요청값 → 랭킹 파일 → ctx(meta.json) 순으로 찾는다.
    var rateCh = toNum(p.rateCh);
    if (rateCh == null && file) rateCh = toNum(file.rateCh);
    if (rateCh == null && ctx) rateCh = toNum(ctx.rateCh);
    if (rateCh != null && rateCh <= 0) rateCh = null;
    var pbBase = String(p.pbBase || 'div').trim().toLowerCase() === 'ch' ? 'ch' : 'div';
    var cat = normCat(p.cat);
    var sort = RANK_SORTS.indexOf(p.sort) >= 0 ? p.sort : 'score';
    // 양방향 컬럼(lastEx·lastDiv·lastCh·fee)의 방향. 기본은 내림차순(높은 순).
    var sortDir = String(p.dir || '').trim().toLowerCase() === 'asc' ? 'asc' : 'desc';
    // limit: 0(또는 미지정) = 무제한(조건 충족 전량 표시), 양수일 때만 상위 limit개로 자른다.
    var limit = parseInt(p.limit, 10);
    if (!isFinite(limit)) limit = 0;
    limit = limit <= 0 ? 0 : Math.min(5000, Math.max(1, limit));

    var out = {
      days: days, minVolD: minVolD, bothUp: !!bothUp, pullback: !!pullback,
      pbBase: pbBase.toUpperCase(), cat: cat, sort: sort, dir: 'desc', limit: limit,
      showAll: !!showAll, scalp: !!scalp, rateCh: rateCh, catTotal: 0, windowStart: null, windowEnd: null,
      totalCandidates: 0, matched: 0, minPts: 0, spanDays: 0,
      totalRows: (file && file.totalRows) || 0, items: []
    };
    if (!file || !file.totalRows || file.windowStart == null || !file.rows || !file.rows.length) {
      out.minPts = (file && file.minPts) || 0;
      out.spanDays = (file && file.spanDays) || 0;
      out.elapsedMs = nowMs() - t0;
      return out;
    }

    var minPts = file.minPts, spanDays = file.spanDays;
    var rowsIn = file.rows;
    var bySid = (ctx && ctx.bySid) || {};
    var candidates = [];
    var rows = [];
    var i, r, e, sid, itemCat;

    // 현재 EX 환산 기준: 같은 랭킹 파일에 들어 있는 엑잘티드 오브 행의 마지막 DIV/CH 시세
    var exDiv = null, exCh = null;
    for (i = 0; i < rowsIn.length; i++) {
      if (rowsIn[i][0] === EX_SID) {
        exDiv = toNum(rowsIn[i][8]);
        exCh = toNum(rowsIn[i][9]);
        break;
      }
    }

    if (showAll) {
      for (i = 0; i < rowsIn.length; i++) {
        r = rowsIn[i];
        sid = r[0];
        e = bySid[sid] || { id: sid, sid: sid, ko: sid, en: sid, fee: null, cat: '기타' };
        if (cat && e.cat !== cat) continue;
        candidates.push(sid);
        out.totalCandidates++;
        var hasD = r[1] > 0, hasCh = r[2] > 0;
        var rawDivChg = r[17], rawChChg = r[18], rawVolD = r[19];
        var pb72Div = r[10], pb72Ch = r[11];
        var pb72 = pbBase === 'ch' ? pb72Ch : pb72Div;
        var peak72 = pbBase === 'ch' ? r[13] : r[12];
        if (minVolD > 0 && (!hasD || rawVolD < minVolD)) continue;
        if (scalp && !scalpPass(r[9], r[14], r[15] != null ? r[15] : r[22])) continue;
        if (bothUp && !(rawDivChg != null && rawDivChg > 0 && rawChChg != null && rawChChg > 0)) continue;
        if (pullback && (pb72 == null || pb72 < -35.0 || pb72 > -7.0)) continue;
        rows.push({
          id: e.id, sid: sid, ko: e.ko, en: e.en, fee: e.fee == null ? null : e.fee,
          lastDiv: r[8], lastCh: r[9], lastEx: exPrice(r[8], r[9], exDiv, exCh),
          divChg: r[3], chChg: r[4],
          r2: r[5], slope: r[6], mdd: r[7],
          pb72: pb72, pb72Div: pb72Div, pb72Ch: pb72Ch, pb72Base: pbBase.toUpperCase(),
          peak72: peak72, peak72Div: r[12], peak72Ch: r[13],
          volDPerDay: r[14], volChPerDay: r[15],
          score: r[16], ptsDiv: r[1], ptsCh: r[2]
        });
      }
      out.catTotal = candidates.length;
    } else {
      for (i = 0; i < rowsIn.length; i++) {
        r = rowsIn[i];
        sid = r[0];
        e = bySid[sid] || { id: sid, sid: sid, ko: sid, en: sid, fee: null, cat: '기타' };
        if (cat && e.cat !== cat) continue;
        var ptsDiv = r[1], ptsCh = r[2];
        var rDivChg = r[17], rChChg = r[18], rVolD = r[19];
        if (!(ptsDiv > 0 && ptsDiv >= minPts && rDivChg != null)) continue;
        out.totalCandidates++;
        var chChgRaw = (ptsCh >= minPts) ? rChChg : null;
        if (rVolD < minVolD) continue;
        if (scalp && !scalpPass(r[9], r[14], r[15] != null ? r[15] : r[22])) continue;
        if (rDivChg <= 0) continue;
        if (bothUp && !(chChgRaw != null && chChgRaw > 0)) continue;
        var pbD = r[10], pbC = r[11];
        var pb = pbBase === 'ch' ? pbC : pbD;
        var pk = pbBase === 'ch' ? r[13] : r[12];
        if (pullback && (pb == null || pb < -35.0 || pb > -7.0)) continue;
        rows.push({
          id: e.id, sid: sid, ko: e.ko, en: e.en, fee: e.fee == null ? null : e.fee,
          lastDiv: r[8], lastCh: r[9], lastEx: exPrice(r[8], r[9], exDiv, exCh),
          divChg: r[3], chChg: (chChgRaw != null) ? r[4] : null,
          r2: r[5], slope: r[6], mdd: r[7],
          pb72: pb, pb72Div: pbD, pb72Ch: pbC, pb72Base: pbBase.toUpperCase(),
          peak72: pk, peak72Div: r[12], peak72Ch: r[13],
          volDPerDay: r[14], volChPerDay: r[22],
          score: r[16], ptsDiv: ptsDiv, ptsCh: ptsCh
        });
      }
    }
    out.matched = rows.length;

    // CH→DIV 괴리(%)·개당 차익(CH)·1만G당 효율을 모든 행에 붙인다(값 없음은 null).
    for (i = 0; i < rows.length; i++) {
      var g = chDivGap(rows[i].lastDiv, rows[i].lastCh, rateCh);
      rows[i].divInCh = g ? g.divInCh : null;
      rows[i].gapCh = g ? g.gapCh : null;
      rows[i].gapPct = g ? g.gapPct : null;
      rows[i].goldEff = g ? goldEff(g.gapCh, rows[i].fee) : null;
    }

    // index for stable tie-break (same as Python's stable sort on the generation order)
    for (i = 0; i < rows.length; i++) rows[i]._i = i;
    var BIG = -1e18;
    function big(v) { var n = toNum(v); return n != null ? n : BIG; }
    function nn(v) { return toNum(v) != null ? 1 : 0; }
    function cmpHolder(a, b, keys, rev) {
      for (var k = 0; k < keys.length; k++) {
        var x = keys[k](a), y = keys[k](b);
        if (x !== y) return rev ? (y > x ? 1 : -1) : (x > y ? 1 : -1);
      }
      return a._i - b._i;
    }
    var keys, rev = true, valFn = null;
    if (sort === 'lastDiv') valFn = function (r) { return r.lastDiv; };
    else if (sort === 'lastCh') valFn = function (r) { return r.lastCh; };
    else if (sort === 'lastEx') valFn = function (r) { return r.lastEx; };
    else if (sort === 'fee') valFn = function (r) { return r.fee; };
    else if (sort === 'gapPct') valFn = function (r) { return r.gapPct; };
    else if (sort === 'goldEff') valFn = function (r) { return r.goldEff; };
    if (valFn) {
      // 현재 DIV·현재 CH·현재 EX·수수료·CH→DIV 괴리·1만G당 효율: 방향 토글(▲ 오름차순 / ▼ 내림차순).
      // null·undefined·NaN·값 없음은 방향과 무관하게 항상 맨 아래.
      if (sortDir === 'asc') {
        rev = false;
        keys = [
          function (r) { return nn(valFn(r)) ? 0 : 1; },
          function (r) { var n = toNum(valFn(r)); return n != null ? n : 0; },
          function (r) { return nn(r.score) ? 0 : 1; },
          function (r) { var n = toNum(r.score); return n != null ? -n : 0; }
        ];
      } else {
        keys = [
          function (r) { return nn(valFn(r)); },
          function (r) { return big(valFn(r)); },
          function (r) { return big(r.score); }
        ];
      }
    } else if (sort === 'div_chg') {
      keys = [function (r) { return nn(r.divChg); }, function (r) { return big(r.divChg); },
              function (r) { return big(r.score); }, function (r) { return big(r.r2); }];
    } else if (sort === 'ch_chg') {
      keys = [function (r) { return nn(r.chChg); }, function (r) { return big(r.chChg); },
              function (r) { return big(r.score); }];
    } else if (sort === 'r2') {
      keys = [function (r) { return nn(r.r2); }, function (r) { return big(r.r2); },
              function (r) { return big(r.score); }];
    } else if (sort === 'mdd') {
      keys = [function (r) { return nn(r.mdd); }, function (r) { return big(r.mdd); },
              function (r) { return big(r.score); }];
    } else if (sort === 'pb72') {
      rev = false;
      keys = [function (r) { return nn(r.pb72) ? 0 : 1; },
              function (r) { var n = toNum(r.pb72); return n != null ? n : 0.0; },
              function (r) { return nn(r.score) ? 0 : 1; },
              function (r) { var n = toNum(r.score); return n != null ? -n : 0.0; }];
    } else if (sort === 'vol') {
      keys = [function (r) { return nn(r.volDPerDay); }, function (r) { return big(r.volDPerDay); },
              function (r) { return big(r.score); }];
    } else {
      keys = [function (r) { return nn(r.score); }, function (r) { return big(r.score); },
              function (r) { return nn(r.divChg); }, function (r) { return big(r.divChg); },
              function (r) { return nn(r.r2); }, function (r) { return big(r.r2); }];
    }
    rows.sort(function (a, b) { return cmpHolder(a, b, keys, rev); });
    for (i = 0; i < rows.length; i++) delete rows[i]._i;

    // 화살표 방향(▲ 오름차순 / ▼ 내림차순): pb72는 항상 오름(깊게 눌린 순), 양방향 컬럼은 선택한 방향, 나머지는 내림.
    out.dir = (sort === 'pb72') ? 'asc' : (valFn ? (sortDir === 'asc' ? 'asc' : 'desc') : 'desc');

    out.items = limit > 0 ? rows.slice(0, limit) : rows;
    out.windowStart = file.windowStart;
    out.windowEnd = file.windowEnd;
    out.minPts = minPts;
    out.spanDays = spanDays;
    out.showAll = !!showAll;
    out.catTotal = showAll ? out.catTotal : 0;
    out.elapsedMs = nowMs() - t0;
    return out;
  }

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  /* Default filter state for the 전체 tab and for a category tab (same as the desktop chart). */
  function defaultsAll() {
    return { minVol: 10, bothUp: 1, pullback: 0, limit: 0, showAll: 0 };
  }
  function defaultsCat() {
    return { minVol: 0, bothUp: 0, pullback: 0, limit: 0, showAll: 1 };
  }

  root.RankCore = {
    RANK_SORTS: RANK_SORTS,
    TOGGLE_SORTS: TOGGLE_SORTS,
    SCALP: SCALP,
    chDivGap: chDivGap,
    goldEff: goldEff,
    scalpPass: scalpPass,
    normDays: normDays,
    applyRanking: applyRanking,
    defaultsAll: defaultsAll,
    defaultsCat: defaultsCat
  };
})(typeof window !== 'undefined' ? window : globalThis);
