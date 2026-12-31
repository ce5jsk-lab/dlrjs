/* dlrjs — ranking core (pure, no DOM).
 * Applies the same filters/sorting/limit as price_chart.py compute_ranking(), using the
 * precomputed per-period rows in data/ranking/{days}.json.
 * Works in browsers and in the QuickJS parity tests (global RankCore).
 */
(function (root) {
  'use strict';

  var RANK_SORTS = ['score', 'div_chg', 'ch_chg', 'r2', 'mdd', 'pb72', 'vol'];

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
    var pbBase = String(p.pbBase || 'div').trim().toLowerCase() === 'ch' ? 'ch' : 'div';
    var cat = normCat(p.cat);
    var sort = RANK_SORTS.indexOf(p.sort) >= 0 ? p.sort : 'score';
    var limit = parseInt(p.limit, 10);
    if (!isFinite(limit)) limit = 30;
    limit = limit <= 0 ? 0 : Math.min(5000, Math.max(1, limit));

    var out = {
      days: days, minVolD: minVolD, bothUp: !!bothUp, pullback: !!pullback,
      pbBase: pbBase.toUpperCase(), cat: cat, sort: sort, limit: limit,
      showAll: !!showAll, catTotal: 0, windowStart: null, windowEnd: null,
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
        if (bothUp && !(rawDivChg != null && rawDivChg > 0 && rawChChg != null && rawChChg > 0)) continue;
        if (pullback && (pb72 == null || pb72 < -35.0 || pb72 > -7.0)) continue;
        rows.push({
          id: e.id, sid: sid, ko: e.ko, en: e.en, fee: e.fee == null ? null : e.fee,
          lastDiv: r[8], lastCh: r[9],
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
        if (rDivChg <= 0) continue;
        if (bothUp && !(chChgRaw != null && chChgRaw > 0)) continue;
        var pbD = r[10], pbC = r[11];
        var pb = pbBase === 'ch' ? pbC : pbD;
        var pk = pbBase === 'ch' ? r[13] : r[12];
        if (pullback && (pb == null || pb < -35.0 || pb > -7.0)) continue;
        rows.push({
          id: e.id, sid: sid, ko: e.ko, en: e.en, fee: e.fee == null ? null : e.fee,
          lastDiv: r[8], lastCh: r[9],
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

    // index for stable tie-break (same as Python's stable sort on the generation order)
    for (i = 0; i < rows.length; i++) rows[i]._i = i;
    var BIG = -1e18;
    function big(v) { return v != null ? v : BIG; }
    function nn(v) { return v != null ? 1 : 0; }
    function cmpHolder(a, b, keys, rev) {
      for (var k = 0; k < keys.length; k++) {
        var x = keys[k](a), y = keys[k](b);
        if (x !== y) return rev ? (y > x ? 1 : -1) : (x > y ? 1 : -1);
      }
      return a._i - b._i;
    }
    var keys, rev = true;
    if (sort === 'div_chg') {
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
      keys = [function (r) { return nn(r.pb72) ? 0 : 1; }, function (r) { return r.pb72 != null ? r.pb72 : 0.0; },
              function (r) { return r.score != null ? 0 : 1; },
              function (r) { return -(r.score != null ? r.score : 0.0); }];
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
    return { minVol: 10, bothUp: 1, pullback: 0, limit: 30, showAll: 0 };
  }
  function defaultsCat() {
    return { minVol: 0, bothUp: 0, pullback: 0, limit: 0, showAll: 1 };
  }

  root.RankCore = {
    RANK_SORTS: RANK_SORTS,
    normDays: normDays,
    applyRanking: applyRanking,
    defaultsAll: defaultsAll,
    defaultsCat: defaultsCat
  };
})(typeof window !== 'undefined' ? window : globalThis);
