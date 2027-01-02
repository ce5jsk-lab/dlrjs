/* dlrjs — PoE2 currency price chart (static/PWA front end) */
(function () {
  'use strict';

  var DATA = 'data/';
  var DIVINE_ID = 'Metadata/Items/Currency/CurrencyModValues';
  var DIVINE_SID = 'CurrencyModValues';

  var $ = function (id) { return document.getElementById(id); };
  var META = null, ITEMS = [], BYSID = {}, CATS = [], rawIds = [];
  var picked = [], series = {}, rateSeries = [];
  var seriesCache = {}, rankCache = {};
  var catSel = '';
  var currentHits = [], activeIdx = -1;
  var rankData = null, geom = null;
  var range = { from: 0, to: 9999999999 };
  var rk = { days: 7, minVol: 10, bothUp: 1, sort: 'gapPct', dir: 'desc', pullback: 0, pbBase: 'div', cat: '', limit: 100, showAll: 0, scalp: 0 };
  var readoutTimer = null;

  // ------------------------------------------------------------ holdings state
  var HOLD = null, HOLD_ERR = null, holdBySid = {}, holdByMarket = {};
  var HOLD_TAB = '__holdings__';
  var chartGuides = [];
  var RANK_TITLE_HTML = '📈 우상향 랭킹 <span class="sub">(기간 안에 꾸준히 오르는 품목 · 보관 최근 14일)</span>';
  var HOLD_TITLE_HTML = '💼 보유 종목 <span class="sub">(승권·제리·톰 · 시간당 평균 시세 기준 · holdings.json)</span>';

  // ------------------------------------------------------------ formatting
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* Deterministic number formatting (fixed decimals, trailing zeros trimmed, thousands grouping).
   * Independent of Intl/toLocaleString so every engine renders the same text. */
  function numFmt(v, d) {
    v = +v;
    if (!isFinite(v)) return '—';
    var neg = v < 0;
    var s = Math.abs(v).toFixed(d);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var body = parts.join('.');
    return (neg && body !== '0') ? '-' + body : body;
  }
  function fmt(v, d) {
    if (d === undefined) d = 4;
    return v == null ? '—' : numFmt(v, d);
  }
  function fmtP(v) {
    if (v == null) return '—';
    var a = Math.abs(v);
    if (a >= 100) return numFmt(v, 2);
    if (a >= 0.01) return numFmt(v, 4);
    return (+v).toPrecision(3);
  }
  function pct(v, d) {
    if (d === undefined) d = 1;
    return v == null ? '—' : (v > 0 ? '+' : '') + (+v).toFixed(d) + '%';
  }
  /* 현재 EX 표시: 100 EX 이상은 정수, 1 이상은 소수 2자리, 그 아래는 유효숫자 유지. */
  function fmtEx(v) {
    if (v == null || !isFinite(v)) return '—';
    var a = Math.abs(v);
    if (a >= 100) return numFmt(v, 0);
    if (a >= 1) return numFmt(v, 2);
    if (a >= 0.01) return numFmt(v, 4);
    return (+v).toPrecision(3);
  }
  /* 현재 DIV·현재 CH·현재 EX·수수료·CH→DIV 괴리·1만G당 효율: 오름차순/내림차순 토글 대상 (ranking.js의 TOGGLE_SORTS와 동일). */
  function isToggleSort(k) {
    var ts = (typeof RankCore !== 'undefined' && RankCore.TOGGLE_SORTS) || ['lastEx', 'lastDiv', 'lastCh', 'fee', 'gapPct', 'goldEff'];
    return ts.indexOf(k) >= 0;
  }
  function syncSortDirBtn() {
    var sd = $('sortDir');
    if (!sd) return;
    var tg = isToggleSort(rk.sort);
    sd.hidden = !tg;
    sd.textContent = (rk.dir === 'asc') ? '↑ 낮은 순' : '↓ 높은 순';
    sd.title = '정렬 방향 바꾸기 (현재 ' + (rk.dir === 'asc' ? '오름차순 ▲' : '내림차순 ▼') + ')';
  }
  function kst(ts) {
    var d = new Date(ts * 1000 + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' +
      pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  }
  function kstHM(ts) {
    if (ts == null) return '—';
    return kst(ts).slice(0, 16);
  }
  function axisLabel(ts) {
    var d = new Date(ts * 1000 + 9 * 3600 * 1000);
    return pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }

  // ------------------------------------------------------------ data loading
  /* Cache-busting: GitHub Pages serves max-age=600, and installed PWAs keep old copies.
   * Data requests always bypass the HTTP cache (no-store) and carry the meta stamp ?v= so the
   * service worker / browser never hand back the previous hour's JSON after an update. */
  function bustUrl(path) {
    var v = (META && META.updatedAtTs != null) ? String(META.updatedAtTs) : String(Date.now());
    return path + (path.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(v);
  }
  function fetchJSON(path, noStore) {
    return fetch(path, noStore ? { cache: 'no-store' } : undefined).then(function (r) {
      if (!r.ok) throw new Error(path + ' HTTP ' + r.status);
      return r.json();
    });
  }

  function buildItems() {
    ITEMS = rawIds.map(function (id) {
      var sid = id.split('/').pop();
      var e = (META.dict && META.dict[sid]) || null;
      return { id: id, sid: sid, ko: e ? e[0] : sid, en: e ? e[1] : sid, fee: e ? e[2] : null, cat: e ? e[3] : '기타' };
    });
    BYSID = {};
    for (var i = 0; i < ITEMS.length; i++) BYSID[ITEMS[i].sid] = ITEMS[i];
    CATS = (META.categories && META.categories.order) || [];
  }

  function renderSyncMeta() {
    var sm = $('syncMeta');
    if (!sm || !META) return;
    var c = META.categories || {};
    sm.textContent = '마지막 갱신 ' + kstHM(META.updatedAtTs) + ' KST · 보관 ' + META.hoursCount + '시간 (' +
      kstHM(META.firstTs) + ' ~ ' + kstHM(META.latestTs) + ') · 1D→CH ' + fmt(META.rateCh, 2) +
      ' · 품목 ' + ITEMS.length + '종 / 사전 ' + (c.total || 0) + '종 · 매시간 :17 자동 갱신';
    sm.className = 'meta';
  }

  function loadMeta() {
    var stamp = Date.now();
    return fetchJSON(DATA + 'meta.json?t=' + stamp, true).then(function (m) {
      META = m;
      return fetchJSON(DATA + 'items.json?t=' + stamp, true);
    }).then(function (ids) {
      rawIds = ids || [];
      buildItems();
      renderSyncMeta();
      renderCatTabs();
      populateCatItems();
      renderFavs();
      syncFavBtn();
    });
  }

  function getRankFile(days) {
    if (rankCache[days]) return Promise.resolve(rankCache[days]);
    return fetchJSON(bustUrl(DATA + 'ranking/' + days + '.json'), true).then(function (d) {
      rankCache[days] = d;
      return d;
    });
  }

  function getSeries(sid) {
    if (seriesCache[sid]) return Promise.resolve(seriesCache[sid]);
    return fetchJSON(bustUrl(DATA + 'series/' + encodeURIComponent(sid) + '.json'), true).then(function (d) {
      var rows = (d.r || []).map(function (r) {
        return { ts: r[0], div: r[1], divLow: r[2], divHigh: r[3], volDiv: r[4], ch: r[5], volCh: r[6] };
      });
      seriesCache[sid] = rows;
      return rows;
    }).catch(function (e) {
      if (/404/.test(String(e))) { seriesCache[sid] = []; return []; }
      throw e;
    });
  }

  // ------------------------------------------------------------ holdings data
  function loadHoldings() {
    return fetchJSON(bustUrl(DATA + 'holdings.json'), true).then(function (d) {
      HOLD = (d && typeof d === 'object') ? d : { items: [] };
      HOLD_ERR = null;
    }).catch(function (e) {
      HOLD_ERR = String(e);
      if (!HOLD) HOLD = { items: [] };
    }).then(function () {
      holdBySid = {}; holdByMarket = {};
      var arr = (HOLD && HOLD.items) || [];
      for (var i = 0; i < arr.length; i++) {
        var h = arr[i];
        if (!h || h.status === 'sold') continue;
        if (h.sid) holdBySid[h.sid] = h;
        if (h.marketId) holdByMarket[h.marketId] = h;
      }
      renderCatTabs();
      populateCatItems();
      renderHoldBar();
      return HOLD;
    });
  }
  function holdItems() {
    var out = [], arr = (HOLD && HOLD.items) || [];
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].status !== 'sold') out.push(arr[i]);
    }
    return out;
  }
  function holdActiveCount() { return holdItems().length; }
  function holdOfSid(sid) { return holdBySid[sid] || null; }
  function holdOfItem(id) {
    if (!id) return null;
    if (holdByMarket[id]) return holdByMarket[id];
    var sid = String(id).split('/').pop();
    return holdBySid[sid] || null;
  }
  function lastPrice(rows) {
    var o = { ts: null, div: null, ch: null, divTs: null, chTs: null };
    if (!rows || !rows.length) return o;
    o.ts = rows[rows.length - 1].ts;
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i];
      if (o.div == null && r.div != null) { o.div = r.div; o.divTs = r.ts; }
      if (o.ch == null && r.ch != null) { o.ch = r.ch; o.chTs = r.ts; }
      if (o.div != null && o.ch != null) break;
    }
    return o;
  }
  /* P&L in the buy currency plus its cross-rate equivalent (META.rateCh = CH per 1 DIV). */
  function holdStats(h, last, rateCh) {
    var o = {
      div: last ? last.div : null, ch: last ? last.ch : null, ts: last ? last.ts : null,
      hasRate: (rateCh != null && isFinite(rateCh) && rateCh > 0),
      curBuy: null, curOther: null, cost: null, value: null,
      pnl: null, pnlPct: null, pnlCross: null, pnlCrossCur: null,
      targetCur: null, targetDist: null, targetDistPct: null, progress: null
    };
    var qty = h && h.qty != null ? +h.qty : null;
    if (h && h.buyUnit != null) {
      o.curBuy = h.buyCurrency === 'CH' ? o.ch : o.div;
      o.curOther = h.buyCurrency === 'CH' ? o.div : o.ch;
      o.cost = qty != null ? (+h.buyUnit) * qty : null;
      if (o.curBuy != null && qty != null) {
        o.value = o.curBuy * qty;
        o.pnl = (o.curBuy - h.buyUnit) * qty;
        o.pnlPct = h.buyUnit > 0 ? (o.curBuy / h.buyUnit - 1) * 100 : null;
      }
      if (o.hasRate && o.pnl != null) {
        if (h.buyCurrency === 'CH') { o.pnlCrossCur = 'DIV'; o.pnlCross = o.pnl / rateCh; }
        else { o.pnlCrossCur = 'CH'; o.pnlCross = o.pnl * rateCh; }
      }
    } else if (h) {
      o.curOther = h.buyCurrency === 'CH' ? o.div : o.ch;
    }
    if (h && h.targetUnit != null) {
      o.targetCur = h.targetCurrency === 'CH' ? o.ch : o.div;
      if (o.targetCur != null) {
        o.targetDist = h.targetUnit - o.targetCur;
        o.targetDistPct = o.targetCur > 0 ? (h.targetUnit / o.targetCur - 1) * 100 : null;
      }
      if (h.buyUnit != null && h.buyCurrency === h.targetCurrency && o.targetCur != null && h.targetUnit !== h.buyUnit) {
        o.progress = Math.max(0, Math.min(1, (o.targetCur - h.buyUnit) / (h.targetUnit - h.buyUnit)));
      }
    }
    return o;
  }

  function clipRange(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.ts >= range.from && r.ts <= range.to) out.push(r);
    }
    return out;
  }

  // ------------------------------------------------------------ categories
  function nameOf(id) {
    for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].id === id) return ITEMS[i].ko + ' (' + ITEMS[i].en + ')';
    return String(id).split('/').pop();
  }
  function catCount(c) {
    var n = 0;
    for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].cat === c) n++;
    return n;
  }
  function renderCatTabs() {
    var box = $('catTabs');
    if (!box) return;
    var nHold = holdActiveCount();
    var html = '<button data-cat="' + HOLD_TAB + '" role="tab" aria-selected="' + (catSel === HOLD_TAB ? 'true' : 'false') +
      '" class="holdTab' + (catSel === HOLD_TAB ? ' on' : '') + '" title="보유 중인 종목 (holdings.json)">💼 보유<span class="cnt">' + nHold + '</span></button>';
    html += '<button data-cat="" role="tab" aria-selected="' + (catSel === '' ? 'true' : 'false') +
      '" class="' + (catSel === '' ? 'on' : '') + '">전체<span class="cnt">' + ITEMS.length + '</span></button>';
    CATS.forEach(function (c) {
      var n = catCount(c);
      html += '<button data-cat="' + esc(c) + '" role="tab" aria-selected="' + (catSel === c ? 'true' : 'false') +
        '" class="' + (catSel === c ? 'on' : '') + ((!n && catSel !== c) ? ' zero' : '') + '">' + esc(c) +
        '<span class="cnt">' + n + '</span></button>';
    });
    var other = catCount('기타');
    if (other && CATS.indexOf('기타') < 0) {
      html += '<button data-cat="기타" role="tab" aria-selected="' + (catSel === '기타' ? 'true' : 'false') +
        '" class="' + (catSel === '기타' ? 'on' : '') + '">기타<span class="cnt">' + other + '</span></button>';
    }
    box.innerHTML = html;
    box.querySelectorAll('button').forEach(function (b) { b.onclick = function () { setCat(b.dataset.cat); }; });
  }
  function holdPool() {
    return holdItems().map(function (h) {
      var e = BYSID[h.sid] || null;
      return e || { id: holdFullId(h), sid: h.sid, ko: h.name || h.sid, en: h.name || h.sid, fee: null, cat: '보유' };
    });
  }
  function catPool() {
    if (catSel === HOLD_TAB) return holdPool();
    if (!catSel) return ITEMS;
    return ITEMS.filter(function (x) { return x.cat === catSel; });
  }
  function populateCatItems() {
    var sel = $('catItems');
    if (!sel) return;
    var cur = picked[0] || '';
    var list = catPool().slice().sort(function (a, b) { return String(a.ko).localeCompare(String(b.ko), 'ko'); });
    sel.innerHTML = '<option value="">품목 선택… (' + list.length + ')</option>' +
      list.map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x.id === cur ? ' selected' : '') + '>' +
          ((x.sid && holdOfSid(x.sid)) ? '💼 ' : '') + esc(x.ko) + ' (' + esc(x.en) + ')</option>';
      }).join('');
  }
  function syncRankControls() {
    document.querySelectorAll('[data-minvol]').forEach(function (x) {
      x.classList.toggle('on', +x.dataset.minvol === +rk.minVol);
    });
    var b = $('rkBoth'); if (b) b.checked = !!rk.bothUp;
    var p = $('rPull'); if (p) p.checked = !!rk.pullback;
    var sc = $('rkScalp'); if (sc) sc.checked = !!rk.scalp;
    document.querySelectorAll('[data-pbbase]').forEach(function (x) {
      x.classList.toggle('on', x.dataset.pbbase === rk.pbBase);
    });
    var ss = $('sortSel'); if (ss) ss.value = rk.sort;
    syncSortDirBtn();
  }
  function isHoldTab() { return catSel === HOLD_TAB; }
  function setHoldView(on) {
    var rb = $('rankBody'); if (rb) rb.classList.toggle('off', !!on);
    var hw = $('holdingsWrap'); if (hw) hw.classList.toggle('off', !on);
    var rw = $('recordsWrap'); if (rw) rw.classList.toggle('off', !on);
    var rt = $('rankTitle'); if (rt) rt.innerHTML = on ? HOLD_TITLE_HTML : RANK_TITLE_HTML;
  }
  function setCat(c) {
    catSel = c || '';
    renderCatTabs(); populateCatItems(); closeHits();
    var rb = $('results'); if (rb) rb.innerHTML = '';
    if ($('search').value.trim()) searchNow();
    if (isHoldTab()) {
      setHoldView(true);
      return renderHoldings();
    }
    setHoldView(false);
    rk.cat = catSel;
    var d = catSel ? RankCore.defaultsCat() : RankCore.defaultsAll();
    rk.minVol = d.minVol; rk.bothUp = d.bothUp; rk.pullback = d.pullback; rk.limit = d.limit; rk.showAll = d.showAll;
    syncRankControls();
    return loadRanking();
  }

  // ------------------------------------------------------------ holdings view
  function holdFullId(h) {
    if (!h) return '';
    return (h.sid && BYSID[h.sid] && BYSID[h.sid].id) || h.marketId || (h.sid ? 'Metadata/Items/' + h.sid : '');
  }
  function ownerClass(o) {
    if (o === '승권') return 'o-user';
    if (o === '제리') return 'o-jerry';
    if (o === '톰') return 'o-tom';
    return 'o-other';
  }
  function curSym(cur) { return String(cur == null ? '' : cur).toUpperCase() === 'CH' ? 'CH' : 'DIV'; }
  function signed(v) { return (v > 0 ? '+' : '') + fmtP(v); }
  function shortTs(ts) { return ts == null ? '—' : kst(ts).slice(5, 16); }
  function pnlClass(v) { return v == null ? 'muted' : (v > 0 ? 'up' : (v < 0 ? 'dn' : 'muted')); }

  function holdPriceText(st) {
    return (st.div != null ? fmtP(st.div) + ' DIV' : '—') + ' · ' + (st.ch != null ? fmtP(st.ch) + ' CH' : '—');
  }
  function holdBuyText(h) {
    return h.buyUnit != null ? fmtP(h.buyUnit) + ' ' + curSym(h.buyCurrency) : '미확인';
  }
  function holdPnlText(h, st) {
    if (h.buyUnit == null) return '— (매수가 미확인)';
    if (st.pnl == null) return '—';
    return signed(st.pnl) + ' ' + curSym(h.buyCurrency) + ' (' + pct(st.pnlPct, 1) + ')';
  }
  function holdCrossText(st, rate) {
    if (st.pnlCross == null) return '';
    return '≈ ' + signed(st.pnlCross) + ' ' + st.pnlCrossCur + ' (1D→CH ' + fmt(rate, 2) + ')';
  }
  function holdTargetText(h, st) {
    if (h.targetUnit == null) return '—';
    return fmtP(h.targetUnit) + ' ' + curSym(h.targetCurrency);
  }
  function holdTargetNote(h, st) {
    var parts = [];
    if (h.targetUnit != null && st.targetDist != null) {
      parts.push(signed(st.targetDist) + ' ' + curSym(h.targetCurrency) + ' (' + pct(st.targetDistPct, 1) + ') 남음');
    }
    if (h.targetNote) parts.push(h.targetNote);
    return parts.join(' · ');
  }

  function holdCardHtml(h, rate) {
    var st = holdStats(h, lastPrice(seriesCache[h.sid] || []), rate);
    var name = h.name || (BYSID[h.sid] ? BYSID[h.sid].ko : h.sid);
    var fid = holdFullId(h);
    var sel = picked[0] && picked[0] === fid;
    var html = '<div class="holdCard' + (sel ? ' picked' : '') + '" role="button" tabindex="0" data-id="' + esc(fid) + '" data-ko="' + esc(name) + '">' +
      '<div class="h-top"><span class="owner ' + ownerClass(h.owner) + '">' + esc(h.owner || '?') + '</span>' +
      (h.round ? '<span class="h-round">' + esc(h.round) + '</span>' : '') +
      '<span class="h-name">' + esc(name) + '</span>' +
      '<span class="h-qty">' + (h.qty != null ? fmt(h.qty, 0) + '개' : '') + '</span></div>' +
      '<div class="h-rows">' +
      '<div class="h-row"><span class="k">매수</span><span class="v">' + esc(holdBuyText(h)) + '</span><span class="note">' + esc(h.buyNote || '') + '</span></div>' +
      '<div class="h-row"><span class="k">현재</span><span class="v">' + esc(holdPriceText(st)) + '</span><span class="note">' + esc(shortTs(st.ts)) + ' 평균</span></div>' +
      '<div class="h-row"><span class="k">평가손익</span><span class="v ' + pnlClass(st.pnl) + '">' + esc(holdPnlText(h, st)) + '</span>' +
        (st.pnlCross != null ? '<span class="note">' + esc(holdCrossText(st, rate)) + '</span>' : '') + '</div>' +
      '<div class="h-row"><span class="k">목표</span><span class="v">' + esc(holdTargetText(h, st)) + '</span><span class="note">' + esc(holdTargetNote(h, st)) + '</span></div>' +
      '</div>';
    if (st.progress != null) {
      var pp = Math.round(st.progress * 100);
      html += '<div class="h-target"><div class="h-bar"><i style="width:' + pp + '%"></i></div>' +
        '<div class="h-prog"><span>매수 ' + fmtP(h.buyUnit) + ' ' + curSym(h.buyCurrency) + '</span><span>' + pp + '%</span><span>목표 ' + fmtP(h.targetUnit) + ' ' + curSym(h.targetCurrency) + '</span></div></div>';
    }
    html += '</div>';
    return html;
  }

  function renderHoldings() {
    var box = $('holdingsWrap');
    if (!box) return Promise.resolve();
    renderRecords();
    var items = holdItems();
    if (!items.length) {
      box.innerHTML = '<div class="rk-empty">' + (HOLD_ERR ? '보유 데이터를 불러오지 못했습니다: ' + esc(HOLD_ERR) : '보유 중인 종목이 없습니다.') + '</div>';
      return Promise.resolve();
    }
    return Promise.all(items.map(function (h) {
      return getSeries(h.sid).catch(function () { return []; });
    })).then(function () {
      var rate = META ? META.rateCh : null;
      var html = '<div class="holdGrid">' + items.map(function (h) { return holdCardHtml(h, rate); }).join('') + '</div>';
      html += '<p class="holdNote">' + (HOLD && HOLD.updatedAt ? '보유 목록 갱신 ' + esc(String(HOLD.updatedAt).replace('T', ' ').slice(0, 16)) + ' · ' : '') +
        esc((HOLD && HOLD.note) || '') + '</p>';
      html += '<p class="fineprint holdDisclaimer">시간당 평균 시세 기준 추정치 · 실시간 호가창 체결가/골드 수수료 별도 · 공개 저장소(holdings.json)</p>';
      box.innerHTML = html;
      box.querySelectorAll('.holdCard').forEach(function (c) {
        var go = function () {
          $('search').value = c.dataset.ko || '';
          var p = pick(c.dataset.id, false);
          var ch = $('chart'); if (ch && ch.scrollIntoView) ch.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return p;
        };
        c.onclick = go;
        c.onkeydown = function (ev) {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          if (ev.preventDefault) ev.preventDefault();
          go();
        };
      });
      markPicked();
      return true;
    });
  }

  // ------------------------------------------------------------ records (🏆 역대 전적)
  var REC_OWNER_ORDER = ['제리', '톰', '승권'];
  function recList() {
    var out = [], arr = (HOLD && HOLD.records) || [];
    for (var i = 0; i < arr.length; i++) if (arr[i]) out.push(arr[i]);
    return out;
  }
  function recSummaryHtml(recs) {
    var by = {}, trophies = {};
    for (var i = 0; i < recs.length; i++) {
      var o = recs[i].owner || '?';
      by[o] = (by[o] || 0) + 1;
      if (recs[i].trophy) trophies[o] = (trophies[o] || 0) + 1;
    }
    var order = REC_OWNER_ORDER.slice();
    Object.keys(by).forEach(function (o) { if (order.indexOf(o) < 0) order.push(o); });
    var html = '<span class="recSum recSumTotal">완료 ' + recs.length + '건</span>';
    order.forEach(function (o) {
      if (!by[o]) return;
      html += '<span class="recSum ' + ownerClass(o) + '">' + esc(o) + ' ' + by[o] +
        (trophies[o] ? '<em>🏆' + trophies[o] + '</em>' : '') + '</span>';
    });
    return html;
  }
  function recCardHtml(r) {
    var conv = r.tone === 'convert';
    var pnl = r.pnl
      ? '<span class="rec-pnl up">' + esc(r.pnl) + (r.pct ? ' <b>' + esc('(' + r.pct + ')') + '</b>' : '') + '</span>'
      : '<span class="rec-pnl conv">— (매매 제외)</span>';
    var res = '';
    if (r.trophy) res += '<span class="recResult win">🏆 ' + esc(r.trophy) + '</span>';
    if (r.result && r.result !== r.trophy) res += '<span class="recResult' + (conv ? ' conv' : '') + '">' + esc(r.result) + '</span>';
    return '<div class="recCard' + (conv ? ' conv' : '') + '">' +
      '<div class="rec-top">' +
        (r.round ? '<span class="h-round">' + esc(r.round) + '</span>' : '') +
        '<span class="owner ' + ownerClass(r.owner) + '">' + esc(r.owner || '?') + '</span>' +
        '<span class="rec-name">' + esc(r.name || '') + '</span>' +
        (r.date ? '<span class="rec-date">' + esc(r.date) + '</span>' : '') +
      '</div>' +
      '<div class="rec-mid">' +
        '<span class="rec-flow"><span class="rec-buy">' + esc(r.buy || '—') + '</span><span class="rec-arrow">→</span><span class="rec-sell">' + esc(r.sell || '—') + '</span></span>' +
        pnl +
      '</div>' +
      '<div class="rec-foot">' + res +
        (r.gold ? '<span class="recGold">골드 ' + esc(r.gold) + '</span>' : '') +
        (r.note ? '<span class="recNote">' + esc(r.note) + '</span>' : '') +
      '</div>' +
      '</div>';
  }
  function renderRecords() {
    var box = $('recordsWrap');
    if (!box) return;
    var recs = recList();
    if (!recs.length) {
      box.innerHTML = '<div class="rk-empty">' + (HOLD_ERR ? '역대 전적을 불러오지 못했습니다: ' + esc(HOLD_ERR) : '아직 기록된 전적이 없습니다.') + '</div>';
      return;
    }
    box.innerHTML = '<div class="recHead">' +
      '<div class="recTitle">🏆 역대 전적 <span class="sub">우리끼리 보는 작은 유흥 거리 · 1D→CH 당시 환율 기준</span></div>' +
      '<div class="recSummary">' + recSummaryHtml(recs) + '</div>' +
      '</div>' +
      '<div class="recGrid" role="list">' + recs.map(recCardHtml).join('') + '</div>' +
      '<p class="fineprint recFoot">' + esc((HOLD && HOLD.recordsNote) || '모두 해당 시점 1D→CH 환율 기준') + '</p>';
  }

  function renderHoldBar() {
    var bar = $('holdBar');
    if (!bar) return;
    var h = holdOfItem(picked[0]);
    if (!h) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
    var st = holdStats(h, lastPrice(seriesCache[h.sid] || []), META ? META.rateCh : null);
    var name = h.name || (BYSID[h.sid] ? BYSID[h.sid].ko : h.sid);
    var out = [];
    out.push('<span class="hb-item"><span class="owner ' + ownerClass(h.owner) + '">' + esc(h.owner || '?') + '</span>' +
      (h.round ? ' <span class="h-round">' + esc(h.round) + '</span>' : '') + ' <b>' + esc(name) + '</b> ' + (h.qty != null ? fmt(h.qty, 0) + '개' : '') + '</span>');
    out.push('<span class="hb-sep"></span>');
    out.push('<span class="hb-item"><span class="hb-k">매수</span><b>' + esc(holdBuyText(h)) + '</b></span>');
    out.push('<span class="hb-item"><span class="hb-k">현재</span><b>' + esc(holdPriceText(st)) + '</b> <span class="hb-sub">' + esc(shortTs(st.ts)) + ' 평균</span></span>');
    out.push('<span class="hb-item"><span class="hb-k">목표</span><b>' + esc(holdTargetText(h, st)) + '</b>' +
      (st.targetDist != null ? ' <span class="hb-sub">' + esc(signed(st.targetDist) + ' ' + curSym(h.targetCurrency) + ' (' + pct(st.targetDistPct, 1) + ') 남음') + '</span>' : '') + '</span>');
    out.push('<span class="hb-item"><span class="hb-k">평가손익</span><b class="' + pnlClass(st.pnl) + '">' + esc(holdPnlText(h, st)) + '</b>' +
      (st.pnlCross != null ? ' <span class="hb-sub">' + esc('≈ ' + signed(st.pnlCross) + ' ' + st.pnlCrossCur) + '</span>' : '') + '</span>');
    bar.innerHTML = out.join('');
    bar.style.display = 'flex';
  }

  // ------------------------------------------------------------ search
  function setActive(i, scroll) {
    if (scroll === undefined) scroll = true;
    var rows = $('results').querySelectorAll('div');
    if (!rows.length) return;
    activeIdx = Math.max(0, Math.min(rows.length - 1, i));
    rows.forEach(function (d, j) { d.classList.toggle('active', j === activeIdx); });
    if (scroll && rows[activeIdx].scrollIntoView) rows[activeIdx].scrollIntoView({ block: 'nearest' });
  }
  function closeHits() { var r = $('results'); if (r) r.style.display = 'none'; activeIdx = -1; }
  function chooseHit(i, add) {
    var it = currentHits[i];
    if (!it) return;
    $('search').value = it.ko;
    closeHits();
    return pick(it.id, !!add);
  }
  function searchNow() {
    var q = $('search').value.trim().toLowerCase(), box = $('results');
    currentHits = []; activeIdx = -1;
    if (!q) { box.innerHTML = ''; box.style.display = 'none'; return; }
    currentHits = catPool().filter(function (x) {
      return x.ko.toLowerCase().indexOf(q) >= 0 || x.en.toLowerCase().indexOf(q) >= 0 || x.id.toLowerCase().indexOf(q) >= 0;
    }).slice(0, 30);
    box.innerHTML = currentHits.map(function (x, i) {
      var hb = holdOfSid(x.sid);
      return '<div data-id="' + esc(x.id) + '" data-i="' + i + '">' + esc(x.ko) +
        (hb ? '<span class="holdBadge">💼 보유</span>' : '') + ' · ' + esc(x.en) +
        (x.fee != null ? ' · 골드 ' + x.fee.toLocaleString() : '') + '</div>';
    }).join('');
    box.style.display = currentHits.length ? 'block' : 'none';
    box.querySelectorAll('div').forEach(function (d, i) {
      d.onmousemove = function () { if (activeIdx !== i) setActive(i, false); };
      d.onclick = function (ev) { chooseHit(i, !!(ev && ev.altKey)); };
    });
    if (currentHits.length) setActive(0, false);
  }

  // ------------------------------------------------------------ picking / series
  function markPicked() {
    document.querySelectorAll('#rankTable tbody tr').forEach(function (tr) { tr.classList.toggle('picked', tr.dataset.id === picked[0]); });
    document.querySelectorAll('#cardList .card').forEach(function (c) { c.classList.toggle('picked', c.dataset.id === picked[0]); });
    document.querySelectorAll('#holdingsWrap .holdCard').forEach(function (c) { c.classList.toggle('picked', c.dataset.id === picked[0]); });
  }
  function pick(id, add) {
    if (add) { if (picked.indexOf(id) < 0 && picked.length < 3) picked.push(id); }
    else picked = [id];
    $('picked').textContent = picked.map(nameOf).join('  vs  ');
    populateCatItems();
    syncFavBtn();
    markPicked();
    return loadSeries();
  }
  function loadSeries() {
    var jobs = picked.map(function (id) {
      var sid = id.split('/').pop();
      return getSeries(sid).then(function (rows) { series[id] = clipRange(rows); });
    });
    return Promise.all(jobs).then(function () {
      return getSeries(DIVINE_SID);
    }).then(function (rows) {
      rateSeries = clipRange(rows);
      draw();
      summarize();
      renderHoldBar();
    });
  }

  function summarize() {
    var el = $('summary');
    if (!picked.length) { el.textContent = ''; return; }
    var s = series[picked[0]];
    if (!s || !s.length) { el.textContent = '데이터 없음 — 보관 기간 안에 이 품목의 관측이 없습니다.'; return; }
    var chg = function (arr, k) {
      var v = arr.filter(function (r) { return r[k] != null; });
      return v.length > 1 ? (v[v.length - 1][k] / v[0][k] - 1) * 100 : null;
    };
    var ext = function (k, fn) {
      var v = s.filter(function (r) { return r[k] != null; });
      return v.length ? v.reduce(function (a, r) { return fn(r[k], a[k]) === r[k] ? r : a; }) : { div: null, ts: s[0].ts };
    };
    var lo = ext('div', Math.min), hi = ext('div', Math.max);
    var it = ITEMS.find(function (x) { return x.id === picked[0]; });
    el.textContent = '기간 등락률 DIV ' + fmt(chg(s, 'div'), 2) + '% · CH ' + fmt(chg(s, 'ch'), 2) + '% | ' +
      '최저 ' + fmt(lo.div) + ' DIV (' + kst(lo.ts) + ') · 최고 ' + fmt(hi.div) + ' DIV (' + kst(hi.ts) + ') | ' +
      '고정 골드 수수료 ' + (it && it.fee != null ? it.fee.toLocaleString() + '골드/개' : '미확인');
  }

  // ------------------------------------------------------------ chart
  function ma(arr, k, hours) {
    var lo = 0, sum = 0, cnt = 0;
    return arr.map(function (r) {
      while (arr[lo].ts <= r.ts - hours * 3600) {
        if (arr[lo][k] != null) { sum -= arr[lo][k]; cnt--; }
        lo++;
      }
      if (r[k] != null) { sum += r[k]; cnt++; }
      return cnt ? sum / cnt : null;
    });
  }
  function renderLegend() {
    var lg = $('legend');
    if (!lg) return;
    var line = function (c, dash) { return '<span class="sw" style="border-top:3px ' + (dash ? 'dashed' : 'solid') + ' ' + c + '"></span>'; };
    var box = function (c) { return '<span class="swb" style="background:' + c + '"></span>'; };
    var L = function (t) { return '<span class="lg">' + t + '</span>'; };
    var main = picked[0] && ITEMS.find(function (x) { return x.id === picked[0]; });
    var cmp = ['#ff6b9d', '#7be495'];
    var out = [
      L(line('#4da3ff') + (main ? esc(main.ko) + ' ' : '') + 'DIV 평균가 (좌측 축)'),
      L(line('#e8a33d') + 'CH 평균가 (우측 축)'),
      L(box('#3a5a8a') + '거래량 (개수)')
    ];
    picked.slice(1, 3).forEach(function (id, i) {
      var it = ITEMS.find(function (x) { return x.id === id; });
      out.push(L(line(cmp[i]) + esc(it ? it.ko : id.split('/').pop()) + ' DIV 평균가'));
    });
    if ($('ovRate').checked) out.push(L(line('#b48cff', true) + '1D→CH 환율'));
    if ($('ovExt').checked) out.push(L(line('#c66', true) + line('#6c6', true) + '저가 / 고가 (이상치 주의)'));
    if ($('ovMa').checked) out.push(L(line('#fff') + '24시간 이동평균 (DIV)'));
    var heldMain = picked[0] ? holdOfItem(picked[0]) : null;
    if (heldMain && heldMain.buyUnit != null) {
      out.push(L(line('#ffd479', true) + '보유 매수 ' + fmtP(heldMain.buyUnit) + (curSym(heldMain.buyCurrency) === 'CH' ? 'CH' : 'D')));
    }
    if (heldMain && heldMain.targetUnit != null) {
      out.push(L(line('#5eead4', true) + '보유 목표 ' + fmtP(heldMain.targetUnit) + (curSym(heldMain.targetCurrency) === 'CH' ? 'CH' : 'D')));
    }
    lg.innerHTML = out.join('');
  }

  function isMobile() {
    try {
      if (window.matchMedia) return window.matchMedia('(max-width:768px)').matches;
    } catch (e) {}
    return (window.innerWidth || 1180) <= 768;
  }

  function sizeCanvas() {
    var c = $('chart'), wrap = $('chartWrap');
    var mob = isMobile();
    var cssW = (wrap && wrap.clientWidth) || c.clientWidth || 0;
    if (!cssW) cssW = mob ? 360 : 1180;
    var cssH = mob ? 300 : 560;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var pw = Math.round(cssW * dpr), ph = Math.round(cssH * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    var ctx = c.getContext('2d');
    if (ctx && ctx.setTransform) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, W: cssW, H: cssH, mobile: mob };
  }

  // ------------------------------------------------------------ holdings chart guides
  function guideFor(kind, value, cur, dLo, dHi, cLo, cHi, hasCh, YD, YC) {
    var axis = String(cur == null ? '' : cur).toUpperCase() === 'CH' ? 'CH' : 'DIV';
    var g = { kind: kind, value: value, cur: axis, axis: axis, inRange: false, edge: null, y: null };
    var lo = axis === 'CH' ? cLo : dLo, hi = axis === 'CH' ? cHi : dHi;
    if (axis === 'CH' && !hasCh) { g.edge = 'top'; return g; }
    if (value == null || !isFinite(value) || !isFinite(lo) || !isFinite(hi) || hi <= lo) { g.edge = 'top'; return g; }
    if (value >= lo && value <= hi) { g.inRange = true; g.y = axis === 'CH' ? YC(value) : YD(value); }
    else g.edge = value > hi ? 'top' : 'bottom';
    return g;
  }
  function guideTag(g) {
    return (g.kind === 'buy' ? '매수 ' : '목표 ') + fmtP(g.value) + (g.cur === 'CH' ? 'CH' : 'D');
  }
  function drawGuides(ctx, guides, L, PW, T, PH, fs) {
    for (var i = 0; i < guides.length; i++) {
      var g = guides[i];
      if (g.value == null || !isFinite(g.value)) continue;
      var col = g.kind === 'buy' ? '#ffd479' : '#5eead4';
      var tag = guideTag(g);
      ctx.font = fs + 'px sans-serif';
      ctx.textAlign = 'left';
      if (g.inRange && g.y != null) {
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(L, g.y); ctx.lineTo(L + PW, g.y); ctx.stroke();
        ctx.setLineDash([]);
        var tw = (ctx.measureText ? ctx.measureText(tag).width : tag.length * fs * 0.62) + 10;
        var py = g.y - 17; if (py < T + 2) py = g.y + 3; if (py > T + PH - 15) py = T + PH - 15;
        ctx.fillStyle = 'rgba(20,22,26,0.88)'; ctx.fillRect(L + 4, py, tw, 14);
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(L + 4, py, tw, 14);
        ctx.fillStyle = col; ctx.fillText(tag, L + 9, py + 11);
      } else {
        var et = (g.edge === 'top' ? '↑ ' : '↓ ') + tag;
        var ew = (ctx.measureText ? ctx.measureText(et).width : et.length * fs * 0.62) + 12;
        var ex = L + PW - ew - 4, ey = g.edge === 'top' ? T + 2 : T + PH - 16;
        ctx.fillStyle = 'rgba(20,22,26,0.92)'; ctx.fillRect(ex, ey, ew, 15);
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.strokeRect(ex, ey, ew, 15);
        ctx.fillStyle = col; ctx.fillText(et, ex + 6, ey + 11);
      }
    }
    ctx.textAlign = 'left';
    ctx.lineWidth = 1;
  }

  function draw() {
    renderLegend();
    var c = $('chart');
    if (!c) return;
    var S = sizeCanvas(), ctx = S.ctx, W = S.W, H = S.H, mob = S.mobile;
    geom = null;
    chartGuides = [];
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'left';
    if (!picked.length || !series[picked[0]] || !series[picked[0]].length) {
      ctx.fillStyle = '#889';
      ctx.font = (mob ? 12 : 14) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('랭킹에서 품목을 탭하거나 검색으로 골라 보세요', W / 2, H / 2);
      ctx.textAlign = 'left';
      return;
    }
    var main = series[picked[0]];
    var L = mob ? 46 : 78, R = mob ? 46 : 78, T = mob ? 28 : 32, B = mob ? 66 : 90, PW = W - L - R, PH = H - T - B;
    var tsAll = [];
    picked.forEach(function (id) { (series[id] || []).forEach(function (r) { tsAll.push(r.ts); }); });
    var t0 = Math.min.apply(null, tsAll), t1 = Math.max.apply(null, tsAll);
    var X = function (ts) { return L + (t1 === t0 ? PW / 2 : (ts - t0) / (t1 - t0) * PW); };
    var vals = function (arr, k) { return arr.map(function (r) { return r[k]; }).filter(function (v) { return v != null; }); };
    var divV = [];
    picked.forEach(function (id) { divV = divV.concat(vals(series[id] || [], 'div')); });
    var chV = vals(main, 'ch');
    if ($('ovExt').checked) { divV = divV.concat(vals(main, 'divLow'), vals(main, 'divHigh')); }
    var scale = function (v) {
      v = v.filter(function (x) { return isFinite(x); });
      if (!v.length) return [0, 1];
      var lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
      var nonneg = lo >= 0;
      if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
      var p = (hi - lo) * 0.05;
      return [nonneg ? Math.max(0, lo - p) : lo - p, hi + p];
    };
    var dScale = scale(divV), cScale = chV.length ? scale(chV) : [0, 1];
    var dLo = dScale[0], dHi = dScale[1], cLo = cScale[0], cHi = cScale[1];
    var YD = function (v) { return T + PH - (v - dLo) / (dHi - dLo) * PH; };
    var YC = function (v) { return T + PH - (v - cLo) / (cHi - cLo) * PH; };
    var fs = mob ? 10 : 12;
    ctx.font = fs + 'px sans-serif';
    var ySteps = mob ? 3 : 4;
    ctx.strokeStyle = '#333';
    for (var i = 0; i <= ySteps; i++) {
      var y = T + PH * i / ySteps;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + PW, y); ctx.stroke();
      ctx.fillStyle = '#9ab';
      ctx.textAlign = 'left';
      ctx.fillText(fmt(dHi - (dHi - dLo) * i / ySteps), mob ? 4 : 8, y + 4);
      ctx.fillText(fmt(cHi - (cHi - cLo) * i / ySteps, 2), L + PW + (mob ? 4 : 8), y + 4);
    }
    ctx.fillStyle = '#9ab';
    ctx.fillText('DIV', mob ? 4 : 8, T - 10);
    ctx.fillText('CH', L + PW + (mob ? 4 : 8), T - 10);
    // X axis labels
    var nx = mob ? 2 : 4;
    for (var j = 0; j <= nx; j++) {
      var ts = t0 + (t1 - t0) * j / nx;
      var lbl = axisLabel(ts);
      if (j === 0) { ctx.textAlign = 'left'; ctx.fillText(lbl, L, H - B + 20); }
      else if (j === nx) { ctx.textAlign = 'right'; ctx.fillText(lbl, L + PW, H - B + 20); }
      else { ctx.textAlign = 'center'; ctx.fillText(lbl, X(ts), H - B + 20); }
    }
    ctx.textAlign = 'left';
    // volume bars (CH market item count, or DIV market)
    var vols = main.map(function (r) { return r.volCh != null ? r.volCh : (r.volDiv != null ? r.volDiv : 0); });
    var vMax = Math.max.apply(null, vols.concat([1]));
    var vh = mob ? 34 : 55;
    ctx.fillStyle = '#3a5a8a';
    main.forEach(function (r, i) {
      var v = vols[i], h = v / vMax * vh;
      ctx.fillRect(X(r.ts) - 1, H - (mob ? 22 : 30) - h, 2, h);
    });
    ctx.fillStyle = '#9ab';
    ctx.fillText('거래량(개수)', L, H - 6);
    var line = function (arr, k, Y, color, dash) {
      ctx.strokeStyle = color; ctx.setLineDash(dash || []);
      ctx.beginPath();
      var pen = false;
      arr.forEach(function (r, i) {
        var v = typeof k === 'function' ? k(r, i) : r[k];
        if (v == null) { pen = false; return; }
        var x = X(r.ts), yy = Y(v);
        if (pen) ctx.lineTo(x, yy); else ctx.moveTo(x, yy);
        pen = true;
      });
      ctx.stroke(); ctx.setLineDash([]);
    };
    if ($('ovExt').checked) {
      line(main, 'divLow', YD, '#c66', [4, 4]);
      line(main, 'divHigh', YD, '#6c6', [4, 4]);
      ctx.fillStyle = '#e99';
      ctx.fillText('저가/고가 점선 — 이상치 주의', L + 8, T + 12);
    }
    line(main, 'ch', YC, '#e8a33d');
    var colors = ['#4da3ff', '#ff6b9d', '#7be495'];
    picked.forEach(function (id, i) { line(series[id] || [], 'div', YD, colors[i]); });
    if ($('ovMa').checked) {
      var m = ma(main, 'div', 24);
      line(main, function (r, i) { return m[i]; }, YD, '#fff');
    }
    if ($('ovRate').checked && rateSeries.length) {
      var rv = vals(rateSeries, 'ch');
      var rSc = scale(rv), rLo = rSc[0], rHi = rSc[1];
      line(rateSeries, 'ch', function (v) { return T + PH - (v - rLo) / (rHi - rLo) * PH; }, '#b48cff', [2, 3]);
      ctx.fillStyle = '#b48cff';
      ctx.fillText('1D→CH ' + fmt(rv[rv.length - 1], 1), L + 8, T + 28);
    }
    // holdings guide lines: buy (gold) / target (teal) on the matching currency axis.
    // Far-outside values never stretch the scale: they become an edge pill instead.
    var heldMain = holdOfItem(picked[0]);
    if (heldMain) {
      if (heldMain.buyUnit != null) {
        chartGuides.push(guideFor('buy', +heldMain.buyUnit, heldMain.buyCurrency, dLo, dHi, cLo, cHi, chV.length > 0, YD, YC));
      }
      if (heldMain.targetUnit != null) {
        chartGuides.push(guideFor('target', +heldMain.targetUnit, heldMain.targetCurrency, dLo, dHi, cLo, cHi, chV.length > 0, YD, YC));
      }
    }
    drawGuides(ctx, chartGuides, L, PW, T, PH, fs, mob);
    geom = { main: main, X: X, t0: t0, t1: t1, L: L, PW: PW, T: T, PH: PH, H: H, guides: chartGuides };
  }

  function placeTip(tip, cx, cy, rect) {
    var pad = 8, ox = 14, oy = 10;
    var vw = document.documentElement.clientWidth || window.innerWidth || 0;
    var vh = document.documentElement.clientHeight || window.innerHeight || 0;
    var tw = tip.offsetWidth || 0, th = tip.offsetHeight || 0;
    var minX = pad, maxX = vw - pad - tw, minY = pad, maxY = vh - pad - th;
    if (rect) {
      minX = Math.max(minX, rect.left + pad); maxX = Math.min(maxX, rect.right - pad - tw);
      minY = Math.max(minY, rect.top + pad); maxY = Math.min(maxY, rect.bottom - pad - th);
    }
    var x = cx + ox, y = cy + oy;
    if (x > maxX) x = cx - tw - ox;
    if (y > maxY) y = cy - th - oy;
    x = Math.min(Math.max(x, minX), Math.max(minX, maxX));
    y = Math.min(Math.max(y, minY), Math.max(minY, maxY));
    x = Math.min(Math.max(x, pad), Math.max(pad, vw - pad - tw));
    y = Math.min(Math.max(y, pad), Math.max(pad, vh - pad - th));
    tip.style.left = Math.round(x) + 'px'; tip.style.top = Math.round(y) + 'px';
  }

  function probe(clientX) {
    if (!geom) return null;
    var c = $('chart');
    var r = c.getBoundingClientRect ? c.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0 };
    var x = clientX - r.left;
    if (x < geom.L) x = geom.L;
    if (x > geom.L + geom.PW) x = geom.L + geom.PW;
    var ts = geom.t0 + (x - geom.L) / geom.PW * (geom.t1 - geom.t0);
    var row = geom.main.reduce(function (a, b) { return Math.abs(b.ts - ts) < Math.abs(a.ts - ts) ? b : a; });
    var rate = rateSeries.reduce(function (a, b) { return !a || Math.abs(b.ts - row.ts) < Math.abs(a.ts - row.ts) ? b : a; }, null);
    if (rate && Math.abs(rate.ts - row.ts) > 3600) rate = null;
    return { row: row, rate: rate, rect: r };
  }

  function tipText(p) {
    var row = p.row, rate = p.rate;
    var it = ITEMS.find(function (x) { return x.id === picked[0]; });
    return kst(row.ts) + '\nCH가 ' + fmt(row.ch, 2) + ' · DIV가 ' + fmt(row.div) + '\n' +
      '거래량 CH ' + fmt(row.volCh, 0) + '개 · DIV ' + fmt(row.volDiv, 0) + '개\n' +
      '1D→CH ' + (rate ? fmt(rate.ch, 1) : '—') + ' · 골드 수수료 ' + (it && it.fee != null ? it.fee.toLocaleString() : '미확인');
  }

  function showReadout(clientX) {
    var p = probe(clientX);
    if (!p) return;
    var ro = $('readout');
    if (!ro) return;
    ro.textContent = tipText(p);
    ro.classList.add('show');
    if (readoutTimer) { clearTimeout(readoutTimer); readoutTimer = null; }
  }
  function hideReadoutSoon() {
    if (readoutTimer) clearTimeout(readoutTimer);
    readoutTimer = setTimeout(function () {
      var ro = $('readout'); if (ro) ro.classList.remove('show');
      readoutTimer = null;
    }, 2500);
  }

  // ------------------------------------------------------------ ranking
  function renderRanking(d) {
    document.querySelectorAll('#rankTable th[data-sort]').forEach(function (th) {
      var on = th.dataset.sort === d.sort;
      th.classList.toggle('active', on);
      if (on) th.dataset.dir = (d.dir === 'asc') ? 'asc' : 'desc'; else delete th.dataset.dir;
    });
    document.querySelectorAll('[data-pbbase]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.pbbase === rk.pbBase);
    });
    var ss = $('sortSel'); if (ss) ss.value = rk.sort;
    syncSortDirBtn();
    var bb = (d.pbBase || 'DIV').toUpperCase();
    $('pbTh').textContent = '72h 눌림 (' + bb + ')';
    $('pbTh').title = '최근 72시간 ' + bb + ' 고점 대비 현재가 위치 (클릭 시 깊게 눌린 순)';
    $('pbNote').textContent = bb;
    var rateCh = (d.rateCh != null && isFinite(+d.rateCh)) ? +d.rateCh : null;
    var rateTxt = rateCh != null ? fmt(rateCh, 2) : '—';
    var gTh = $('gapTh');
    if (gTh) gTh.title = 'CH→DIV 괴리(%) = (현재 DIV × 1D→CH 환율 − 현재 CH) ÷ 현재 CH × 100 · 현재 환율 1D→CH ' + rateTxt + ' · 클릭: 높은 순 ▼ ↔ 낮은 순 ▲';
    var eTh = $('goldEffTh');
    if (eTh) eTh.title = '1만G당 효율 = 개당 차익(CH) ÷ 골드 수수료 × 10,000 · 개당 차익 = 현재 DIV × 환율 − 현재 CH · 클릭: 높은 순 ▼ ↔ 낮은 순 ▲';
    var fmtT = function (ts) { return ts == null ? '—' : kstHM(ts); };
    var shown = (d.items || []).length;
    var tail = (d.pullback ? ' · 눌림목 -7~-35%만 (' + bb + ')' : '') + ' · 72h 기준 ' + bb +
      (d.scalp ? ' · ⚡ 스캘핑 필터 ON(시간당 환산 CH≥500·DIV≥40·CH가≥0.3) · 1D→CH ' + rateTxt : '') + ' · ' +
      fmtT(d.windowStart) + ' ~ ' + fmtT(d.windowEnd) + ' · ' + d.elapsedMs + 'ms';
    if (d.cat) {
      var total = (d.catTotal != null) ? d.catTotal : (d.showAll ? d.matched : d.totalCandidates);
      $('rkMeta').textContent = '카테고리 ' + d.cat + ' · ' + shown + '/' + total + '개 표시' +
        (d.showAll ? '' : ' · 조건 충족 ' + d.matched + '개 / 최소관측 통과 ' + d.totalCandidates + '개 (최소 ' + d.minPts + '관측)') + tail;
    } else {
      $('rkMeta').textContent = '조건 충족 ' + d.matched + '개 / 최소관측 통과 ' + d.totalCandidates + '개 (최소 ' + d.minPts + '관측)' + tail;
    }
    var tb = $('rankTable').querySelector('tbody');
    var cl = $('cardList');
    if (!d.items || !d.items.length) {
      tb.innerHTML = '<tr><td colspan="14" class="rk-empty">조건에 맞는 후보가 없습니다. — 거래량 기준을 낮추거나 \'DIV·CH 동반 상승만\'·\'눌림목만\'·\'⚡ 스캘핑 필터\' 체크를 풀어 보세요.</td></tr>';
      if (cl) cl.innerHTML = '<div class="rk-empty">조건에 맞는 후보가 없습니다. — 거래량 기준을 낮추거나 \'DIV·CH 동반 상승만\'·\'눌림목만\'·\'⚡ 스캘핑 필터\' 체크를 풀어 보세요.</div>';
      return;
    }
    var ob = bb === 'DIV' ? 'CH' : 'DIV';
    var rowsHtml = [], cardsHtml = [];
    d.items.forEach(function (it, i) {
      var dcls = it.divChg == null ? 'muted' : (it.divChg > 0 ? 'up' : 'dn');
      var ccls = it.chChg == null ? 'muted' : (it.chChg > 0 ? 'up' : 'dn');
      var mcls = it.mdd == null ? 'muted' : (it.mdd <= -40 ? 'dn' : (it.mdd < 0 ? 'warn' : 'muted'));
      var pb72 = it.pb72, sweet = pb72 != null && pb72 >= -35 && pb72 <= -7;
      var pbcls = sweet ? 'num pb-sweet' : (pb72 == null ? 'num pb-none' : 'num');
      var pbOther = ob === 'CH' ? it.pb72Ch : it.pb72Div;
      var pbTitle = bb + ' 기준 ' + pct(pb72, 2) + ' · ' + ob + ' 기준 ' + pct(pbOther, 2);
      var selCls = picked[0] === it.id ? ' class="picked"' : '';
      var held = holdOfSid(it.sid);
      var hb = held ? '<span class="holdBadge" title="' + esc((held.owner || '') + ' 보유 ' + (held.qty != null ? held.qty + '개' : '') + ' · ' + (held.buyNote || '')) + '">💼 보유</span>' : '';
      // CH→DIV 괴리(%)·1만G당 효율: 양수는 초록, 음수는 빨강, 값 없음은 회색.
      var gapPct = it.gapPct, gapCh = it.gapCh, gEff = it.goldEff;
      var gapCls = gapPct == null ? 'muted' : (gapPct > 0 ? 'up' : (gapPct < 0 ? 'dn' : 'muted'));
      var effCls = gEff == null ? 'muted' : (gEff > 0 ? 'up' : (gEff < 0 ? 'dn' : 'muted'));
      var gapSub = gapCh == null ? '—' : ((gapCh > 0 ? '+' : '') + numFmt(gapCh, 2) + '카');
      var feeTxt = it.fee != null ? (+it.fee).toLocaleString('ko-KR') + 'G' : '미확인';
      var gapTitle = gapPct == null ? 'DIV·CH 시세 또는 환율이 없어 괴리를 계산할 수 없습니다'
        : 'CH→DIV 괴리 ' + pct(gapPct, 2) + ' = (DIV ' + fmtP(it.lastDiv) + ' × ' + rateTxt + ' − CH ' + fmtP(it.lastCh) + ') ÷ CH ' + fmtP(it.lastCh) + ' × 100'
          + ' · DIV 환산 ' + fmtP(it.divInCh) + ' CH − CH ' + fmtP(it.lastCh) + ' CH = ' + (gapCh > 0 ? '+' : '') + numFmt(gapCh, 4) + ' CH'
          + ' · 1D→CH ' + rateTxt + ' · 수수료 ' + feeTxt;
      var effTitle = gEff == null ? '수수료 정보가 없어 1만G당 효율을 계산할 수 없습니다'
        : '1만G당 효율 ' + (gEff > 0 ? '+' : '') + (+gEff).toFixed(2) + '카 = 개당 차익 ' + (gapCh > 0 ? '+' : '') + numFmt(gapCh, 4) + ' CH ÷ 수수료 ' + feeTxt + ' × 10,000';
      rowsHtml.push('<tr' + selCls + ' data-id="' + esc(it.id) + '" data-ko="' + esc(it.ko) + '">' +
        '<td class="rk-no">' + (i + 1) + '</td>' +
        '<td><div class="ko">' + esc(it.ko) + hb + '</div><div class="en">' + esc(it.en) + '</div></td>' +
        '<td class="num">' + fmtP(it.lastDiv) + '</td>' +
        '<td class="num">' + fmtP(it.lastCh) + '</td>' +
        '<td class="num">' + fmtEx(it.lastEx) + '</td>' +
        '<td class="num ' + dcls + '">' + pct(it.divChg) + '</td>' +
        '<td class="num ' + ccls + '">' + pct(it.chChg) + '</td>' +
        '<td class="num">' + (it.r2 == null ? '—' : (+it.r2).toFixed(2)) + '</td>' +
        '<td class="num ' + mcls + '">' + pct(it.mdd) + '</td>' +
        '<td class="' + pbcls + '" title="' + esc(pbTitle) + '"><div>' + pct(pb72) + '</div><div class="pb-alt">' + ob + ' ' + pct(pbOther) + '</div></td>' +
        '<td class="num">' + (it.volDPerDay == null ? '—' : Math.round(it.volDPerDay).toLocaleString('ko-KR')) + '</td>' +
        '<td class="num">' + (it.fee != null ? it.fee.toLocaleString('ko-KR') : '—') + '</td>' +
        '<td class="num rk-gap ' + gapCls + '" title="' + esc(gapTitle) + '"><div>' + pct(gapPct, 1) + '</div><div class="pb-alt">' + gapSub + '</div></td>' +
        '<td class="num rk-gapeff ' + effCls + '" title="' + esc(effTitle) + '">' + (gEff == null ? '—' : (gEff > 0 ? '+' : '') + (+gEff).toFixed(1) + '카') + '</td></tr>');
      cardsHtml.push('<div class="card' + (picked[0] === it.id ? ' picked' : '') + '" role="button" tabindex="0" data-id="' + esc(it.id) + '" data-ko="' + esc(it.ko) + '">' +
        '<div class="c-top"><span class="c-rank">' + (i + 1) + '</span><span class="c-ko">' + esc(it.ko) + hb + '</span>' +
        '<span class="c-score ' + gapCls + '" title="' + esc(gapTitle) + '">' + pct(gapPct, 1) + '</span></div>' +
        '<div class="c-mid"><span><span class="lbl">DIV</span>' + fmtP(it.lastDiv) + '</span>' +
        '<span><span class="lbl">CH</span>' + fmtP(it.lastCh) + '</span>' +
        '<span><span class="lbl">EX</span>' + fmtEx(it.lastEx) + '</span>' +
        '<span class="' + dcls + '"><span class="lbl">DIV</span>' + pct(it.divChg) + '</span>' +
        '<span class="' + ccls + '"><span class="lbl">CH</span>' + pct(it.chChg) + '</span>' +
        '<span class="' + effCls + '" title="' + esc(effTitle) + '"><span class="lbl">1만G</span>' + (gEff == null ? '—' : (gEff > 0 ? '+' : '') + (+gEff).toFixed(1) + '카') + '</span></div>' +
        '<div class="c-bot"><span class="' + (sweet ? 'pb-sweet' : '') + '">72h 눌림 ' + bb + ' ' + pct(pb72) + '</span>' +
        '<span>거래량 ' + (it.volDPerDay == null ? '—' : Math.round(it.volDPerDay).toLocaleString('ko-KR')) + 'D/일</span>' +
        '<span class="c-en">' + esc(it.en) + '</span></div></div>');
    });
    tb.innerHTML = rowsHtml.join('');
    if (cl) cl.innerHTML = cardsHtml.join('');
  }

  function loadRanking() {
    var metaEl = $('rkMeta');
    if (metaEl) metaEl.textContent = '불러오는 중…';
    return getRankFile(rk.days).then(function (file) {
      rankData = RankCore.applyRanking(file, {
        days: rk.days, minVolD: rk.minVol, bothUp: rk.bothUp, pullback: rk.pullback,
        pbBase: rk.pbBase, sort: rk.sort, dir: rk.dir, limit: rk.limit, cat: rk.cat, showAll: rk.showAll,
        scalp: rk.scalp, rateCh: META && META.rateCh
      }, { bySid: BYSID, rateCh: META && META.rateCh });
      renderRanking(rankData);
      return rankData;
    }).catch(function (e) {
      if (metaEl) metaEl.textContent = '랭킹 불러오기 실패: ' + e;
      var tb = $('rankTable'); if (tb) tb.querySelector('tbody').innerHTML = '';
      var cl = $('cardList'); if (cl) cl.innerHTML = '';
    });
  }

  // ------------------------------------------------------------ favorites
  function favs() {
    try { return JSON.parse(localStorage.getItem('poe2favs') || '[]'); } catch (e) { return []; }
  }
  function renderFavs() {
    var box = $('favs');
    if (!box) return;
    box.innerHTML = favs().map(function (id) {
      return '<span class="chip" data-id="' + esc(id) + '">' + esc(nameOf(id)) + '</span>';
    }).join(' ');
    box.querySelectorAll('.chip').forEach(function (ch) {
      ch.onclick = function () { return pick(ch.dataset.id, false); };
    });
  }
  function syncFavBtn() {
    var b = $('fav');
    if (!b) return;
    b.textContent = (picked.length && favs().indexOf(picked[0]) >= 0) ? '★ 즐겨찾기' : '☆ 즐겨찾기';
  }
  function toggleFav() {
    if (!picked.length) return;
    var f = favs();
    f = f.indexOf(picked[0]) >= 0 ? f.filter(function (x) { return x !== picked[0]; }) : f.concat([picked[0]]);
    try { localStorage.setItem('poe2favs', JSON.stringify(f)); } catch (e) {}
    renderFavs();
    syncFavBtn();
  }

  // ------------------------------------------------------------ refresh
  function refreshAll() {
    seriesCache = {}; rankCache = {};
    return loadMeta().then(function () {
      return loadHoldings();
    }).then(function () {
      if (picked.length) return loadSeries();
      return null;
    }).then(function () {
      renderHoldBar();
      if (isHoldTab()) return renderHoldings();
      return loadRanking();
    });
  }

  function manualRefresh() {
    var btn = $('syncRefresh'), msg = $('syncRefreshMsg');
    if (btn) { btn.classList.add('busy'); btn.disabled = true; }
    if (msg) { msg.className = 'miniRefreshMsg'; msg.textContent = '새 데이터 확인 중…'; }
    return refreshAll().then(function () {
      if (btn) { btn.classList.remove('busy'); btn.disabled = false; }
      if (msg) {
        msg.className = 'miniRefreshMsg ok';
        msg.textContent = '✓ ' + kstHM(META && META.latestTs) + ' 기준 최신';
      }
    }).catch(function (e) {
      if (btn) { btn.classList.remove('busy'); btn.disabled = false; }
      if (msg) { msg.className = 'miniRefreshMsg err'; msg.textContent = '새로고침 실패: ' + e; }
    });
  }

  // ------------------------------------------------------------ immediate collect (⚡)
  /* Apps Script 웹앱 URL과 비밀키는 공개 저장소에 절대 넣지 않는다: 이 브라우저의 localStorage에만 둔다.
   * (기기별 1회 설정 · 코드·커밋·로그 어디에도 값이 남지 않게 URL/키를 출력하지 않는다.) */
  var COLLECT_LS_URL = 'dlrjs.collect.url';
  var COLLECT_LS_KEY = 'dlrjs.collect.key';
  var COLLECT_LS_LAST = 'dlrjs.collect.last';
  var COLLECT_LOCK_MS = 60000;       // 클라이언트 연타 방지 60초
  var COLLECT_POLL_START_MS = 30000; // 호출 후 30초 뒤부터 확인
  var COLLECT_POLL_EVERY_MS = 5000;
  var COLLECT_POLL_MAX_MS = 120000;  // 최대 2분 폴링
  var collectJob = null;             // {baseTs, startedAt, deadlineAt, timer, announced}
  var collecting = false;

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function collectConfig() {
    return { url: String(lsGet(COLLECT_LS_URL) || '').trim(), key: lsGet(COLLECT_LS_KEY) || '' };
  }
  function isCollectConfigured() {
    var c = collectConfig();
    return !!(c.url && c.key);
  }
  /* Apps Script 웹앱 URL만 허용 — 비밀키가 엉뚱한 주소로 나가는 것을 막는다. */
  function isValidCollectUrl(u) {
    if (!/^https:\/\//i.test(u)) return false;
    var m = /^https:\/\/([^\/?#]+)/i.exec(u);
    var host = m ? m[1].toLowerCase().replace(/:\d+$/, '') : '';
    return host === 'script.google.com' || host === 'script.googleusercontent.com';
  }
  function saveCollectConfig(url, key) {
    url = String(url == null ? '' : url).trim();
    key = String(key == null ? '' : key).trim();
    if (!isValidCollectUrl(url)) return { ok: false, error: 'Apps Script 웹앱 URL(https://script.google.com/macros/s/…/exec)을 입력하세요.' };
    if (!key) return { ok: false, error: '비밀키를 입력하세요.' };
    if (!lsSet(COLLECT_LS_URL, url) || !lsSet(COLLECT_LS_KEY, key)) {
      return { ok: false, error: '이 브라우저의 localStorage에 저장하지 못했어요 (시크릿 모드·저장 공간 확인).' };
    }
    return { ok: true };
  }
  function clearCollectConfig() {
    lsDel(COLLECT_LS_URL); lsDel(COLLECT_LS_KEY);
  }
  function collectCooldownLeft(now) {
    var last = +(lsGet(COLLECT_LS_LAST) || 0);
    if (!isFinite(last) || last <= 0) return 0;
    var left = COLLECT_LOCK_MS - ((now == null ? Date.now() : now) - last);
    return left > 0 ? left : 0;
  }

  function collectBanner(text, kind) {
    var b = $('collectBanner');
    if (!b) return;
    if (!text) { b.hidden = true; b.textContent = ''; b.className = 'collectBanner'; return; }
    b.hidden = false;
    b.className = 'collectBanner' + (kind ? ' ' + kind : '');
    b.textContent = text;
  }
  function collectModalMsg(text, kind) {
    var el = $('collectModalMsg');
    if (!el) return;
    el.className = 'modalMsg' + (kind ? ' ' + kind : '');
    el.textContent = text || '';
  }
  function openCollectModal() {
    var m = $('collectModal');
    if (!m) return;
    var c = collectConfig();
    var u = $('collectUrl'), k = $('collectKey');
    if (u) u.value = c.url || '';
    if (k) k.value = c.key || '';
    collectModalMsg('');
    m.hidden = false;
    if (u && !u.value && u.focus) { try { u.focus(); } catch (e) {} }
  }
  function closeCollectModal() {
    var m = $('collectModal');
    if (m) m.hidden = true;
  }
  function collectModalSave() {
    var u = $('collectUrl'), k = $('collectKey');
    var r = saveCollectConfig(u ? u.value : '', k ? k.value : '');
    if (!r.ok) { collectModalMsg(r.error, 'err'); return r; }
    collectModalMsg('');
    closeCollectModal();
    collectBanner('⚙ 설정 저장됨 — 이 기기에서만 ⚡ 즉시 수집을 쓸 수 있어요', 'ok');
    return r;
  }
  function collectModalDelete() {
    clearCollectConfig();
    var u = $('collectUrl'), k = $('collectKey');
    if (u) u.value = '';
    if (k) k.value = '';
    collectModalMsg('저장된 설정을 삭제했어요. 이제 ⚡를 누르면 설정 창이 열립니다.', 'ok');
    collectBanner('');
    return { ok: true };
  }
  function collectModalReset() {
    clearCollectConfig();
    var u = $('collectUrl'), k = $('collectKey');
    if (u) { u.value = ''; try { if (u.focus) u.focus(); } catch (e) {} }
    if (k) k.value = '';
    collectModalMsg('입력칸을 비웠어요. 웹앱 URL과 비밀키를 다시 넣고 저장하세요.', 'info');
    return { ok: true };
  }

  /* 트리거 URL: web app URL + ?key=<비밀키>. 이 문자열은 localStorage 값으로만 만들고 어디에도 저장·출력하지 않는다. */
  function collectTargetUrl(cfg) {
    var sep = cfg.url.indexOf('?') >= 0 ? '&' : '?';
    return cfg.url + sep + 'key=' + encodeURIComponent(cfg.key) + '&t=' + Date.now();
  }

  /* Apps Script doGet은 302(script.googleusercontent.com)를 거치므로 브라우저 CORS가 막을 수 있다.
   * 1) 일반 fetch로 JSON 응답을 먼저 읽어 보고(ok/cooldown/unauthorized 판별),
   * 2) CORS·리다이렉트로 읽지 못하면 mode:'no-cors'(opaque)로 한 번 더 보낸다 — 요청은 서버에 도착하지만 응답 내용은 못 읽는다.
   * 어느 쪽이든 실제 반영 여부는 아래 meta.json updatedAtTs 폴링으로 확인한다. */
  function collectRequest(cfg) {
    var target = collectTargetUrl(cfg);
    return fetch(target, { method: 'GET', redirect: 'follow', cache: 'no-store' }).then(function (r) {
      if (!r || r.type === 'opaque' || r.type === 'opaqueredirect') return { mode: 'opaque', status: 0, json: null };
      if (typeof r.text !== 'function') return { mode: 'json', status: (r && r.status) || 0, json: null };
      return r.text().then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (e) {}
        if (!j && /^\s*</.test(txt || '')) return { mode: 'json', status: (r && r.status) || 0, json: null, html: true };
        return { mode: 'json', status: (r && r.status) || 0, json: j };
      });
    }).catch(function () {
      return fetch(target, { method: 'GET', mode: 'no-cors', redirect: 'follow', cache: 'no-store' }).then(function () {
        return { mode: 'no-cors', status: 0, json: null };
      }).catch(function () {
        return { mode: 'failed', status: 0, json: null };
      });
    });
  }

  function fetchMetaTs() {
    return fetchJSON(DATA + 'meta.json?t=' + Date.now(), true).then(function (m) {
      return (m && m.updatedAtTs != null) ? m.updatedAtTs : null;
    }).catch(function () { return null; });
  }
  function collectBaselineTs() {
    return fetchMetaTs().then(function (ts) {
      if (ts != null) return ts;
      return (META && META.updatedAtTs != null) ? META.updatedAtTs : null;
    });
  }

  function finishCollect(kind, message) {
    var job = collectJob;
    if (job && job.timer) clearTimeout(job.timer);
    collectJob = null;
    collecting = false;
    var btn = $('syncCollect');
    if (btn) { btn.classList.remove('busy'); btn.disabled = false; }
    if (message) collectBanner(message, kind);
    return kind;
  }
  function startCollectPolling(baseTs) {
    var now = Date.now();
    collectJob = { baseTs: baseTs, startedAt: now, deadlineAt: now + COLLECT_POLL_MAX_MS, timer: null, announced: false };
    collectJob.timer = setTimeout(collectPollTick, COLLECT_POLL_START_MS);
    return collectJob;
  }
  function collectJobSuccess(newTs) {
    var job = collectJob;
    if (job && job.timer) clearTimeout(job.timer);
    collectBanner('✅ 새 데이터 도착 — 자동 새로고침 중…', 'ok');
    return refreshAll().then(function () {
      finishCollect('ok', '✅ 새 데이터 반영 완료 · 마지막 갱신 ' + kstHM(newTs) + ' KST');
      return { refreshed: true, updatedAtTs: newTs };
    }).catch(function (e) {
      finishCollect('err', '새 데이터는 도착했지만 새로고침에 실패했어요: ' + e);
      return { refreshed: false, error: String(e) };
    });
  }
  function collectPollTick() {
    var job = collectJob;
    if (!job) return Promise.resolve(null);
    var now = Date.now();
    var final = now >= job.deadlineAt;
    if (!job.announced) {
      job.announced = true;
      collectBanner('⏳ 수집 요청 보냄… 약 45초 뒤 자동 새로고침 (새 데이터 확인 중 · 최대 2분)', 'info');
    }
    return fetchMetaTs().then(function (ts) {
      if (collectJob !== job) return null;
      if (ts != null && job.baseTs != null && ts !== job.baseTs) return collectJobSuccess(ts);
      if (job.baseTs == null && ts != null) job.baseTs = ts;
      return null;
    }).catch(function () { return null; }).then(function (r) {
      if (collectJob !== job) return r;
      if (final) {
        var latest = (META && META.updatedAtTs != null) ? kstHM(META.updatedAtTs) : null;
        finishCollect('info', '이미 최신 데이터예요' + (latest ? ' (마지막 갱신 ' + latest + ' KST)' : ''));
        return null;
      }
      job.timer = setTimeout(collectPollTick, Math.max(0, Math.min(COLLECT_POLL_EVERY_MS, job.deadlineAt - Date.now())));
      return r;
    });
  }

  function collectNow() {
    if (!isCollectConfigured()) {
      collectBanner('');
      openCollectModal();
      return Promise.resolve({ opened: true });
    }
    if (collecting) return Promise.resolve({ busy: true });
    var now = Date.now();
    var waitMs = collectCooldownLeft(now);
    if (waitMs > 0) {
      var secs = Math.ceil(waitMs / 1000);
      collectBanner('⏳ 방금 요청했어요 — ' + secs + '초 후 다시 보낼 수 있어요', 'warn');
      return Promise.resolve({ cooldown: secs });
    }
    var cfg = collectConfig();
    collecting = true;
    lsSet(COLLECT_LS_LAST, String(now));   // 클라이언트 60초 잠금은 요청 시도 시점부터
    var btn = $('syncCollect');
    if (btn) { btn.classList.add('busy'); btn.disabled = true; }
    collectBanner('⚡ 수집 요청 보냄… 약 45초 뒤 자동 새로고침', 'info');
    return collectBaselineTs().then(function (baseTs) {
      return collectRequest(cfg).then(function (res) { return { baseTs: baseTs, res: res || {} }; });
    }).then(function (x) {
      var res = x.res;
      var j = res.json;
      if (res.mode === 'failed') {
        finishCollect('err', '❌ 네트워크 오류로 수집 요청을 보내지 못했어요. 연결과 웹앱 URL을 확인하세요.');
        return { error: 'network' };
      }
      if (!j && res.html) {
        finishCollect('err', '❌ 웹앱이 JSON 대신 HTML을 돌려줬어요 — 배포 액세스(모든 사용자)와 URL 끝 /exec을 확인하세요.');
        return { error: 'html' };
      }
      if (!j && res.status && res.status >= 400) {
        finishCollect('err', '❌ 수집 요청 실패: 웹앱 URL을 확인하세요. (HTTP ' + res.status + ')');
        return { error: 'http', status: res.status };
      }
      if (j && j.ok === false) {
        if (j.error === 'cooldown' || j.retryAfterSec) {
          var rs = Math.ceil(+(j.retryAfterSec || 180));
          finishCollect('warn', '⏳ 서버 쿨타임 중이에요 — 약 ' + rs + '초 후 다시 보낼 수 있어요');
          return { error: 'cooldown', retryAfterSec: rs };
        }
        if (j.error === 'unauthorized') {
          finishCollect('err', '❌ 비밀키가 맞지 않아요 — ⚙ 설정에서 다시 확인하세요');
          return { error: 'unauthorized' };
        }
        finishCollect('err', '❌ 수집 요청이 거절됐어요 (' + String(j.error || 'error') + ')');
        return { error: String(j.error || 'error') };
      }
      startCollectPolling(x.baseTs);
      return { sent: true, mode: res.mode || 'json', baseline: x.baseTs };
    }, function (e) {
      finishCollect('err', '❌ 수집 요청 중 오류: ' + e);
      return { error: 'exception' };
    });
  }

  function bindCollect() {
    var sc = $('syncCollect');
    if (sc) sc.onclick = function () { return collectNow(); };
    var cfg = $('collectCfg');
    if (cfg) cfg.onclick = function () { openCollectModal(); };
    var banner = $('collectBanner');
    if (banner) banner.onclick = function () { collectBanner(''); };
    var save = $('collectSave');
    if (save) save.onclick = function () { return collectModalSave(); };
    var del = $('collectDelete');
    if (del) del.onclick = function () { return collectModalDelete(); };
    var reset = $('collectReset');
    if (reset) reset.onclick = function () { return collectModalReset(); };
    var close = $('collectClose');
    if (close) close.onclick = function () { closeCollectModal(); };
    var modal = $('collectModal');
    if (modal && modal.addEventListener) {
      modal.addEventListener('click', function (e) { if (e && e.target === modal) closeCollectModal(); });
    }
    if (document.addEventListener) {
      document.addEventListener('keydown', function (e) {
        if (e && e.key === 'Escape') { var m = $('collectModal'); if (m && !m.hidden) closeCollectModal(); }
      });
    }
  }

  // ------------------------------------------------------------ wiring
  // ------------------------------------------------------------ 🗺️ pathstone tab (waystone.js)
  var WS = null;
  var wsToastTimer = null;
  var wsAnalyzeTimer = null;

  function wsW() { return (typeof window !== 'undefined' && window.Waystone) || null; }

  function wsDefaultMin(key) {
    var d = { efficiency: 30, monsterRarity: 50, itemRarity: 35, waystoneChance: 110, packSize: 40 };
    return d[key] || 30;
  }

  function wsInitState() {
    var W = wsW();
    WS = { grade: '15+16', preset: '5카+', useCustom: false, customMode: 'and', excludeDanger: false, ruleFilter: 'all', custom: {} };
    if (W) W.STATS.forEach(function (st) { WS.custom[st.key] = { on: false, min: wsDefaultMin(st.key) }; });
  }

  function wsCustomConds() {
    var W = wsW(), out = [];
    if (!W || !WS) return out;
    W.STATS.forEach(function (st) { if (WS.custom[st.key] && WS.custom[st.key].on) out.push({ stat: st.key, min: WS.custom[st.key].min }); });
    return out;
  }

  function wsComputeRegex() {
    var W = wsW();
    if (!W || !WS) return '';
    if (WS.useCustom) {
      return W.buildCustomRegex({ grade: WS.grade, conds: wsCustomConds(), mode: WS.customMode, excludeDanger: WS.excludeDanger });
    }
    return W.buildPresetRegex(WS.preset, WS.grade, { excludeDanger: WS.excludeDanger });
  }

  function wsPresetNoteText() {
    var W = wsW();
    if (!W || !WS) return '';
    if (WS.useCustom) {
      return '커스텀 옵션 빌더 · ' + (WS.customMode === 'and' ? '모두 만족(AND)' : '핵심 중 조합(OR)') + ' · 선택한 옵션 ' + wsCustomConds().length + '개';
    }
    var p = W.getPreset(WS.preset);
    if (!p) return '';
    var badge = (p.source === '실측') ? '실측 원문' : (p.measured ? '실측 기반' : '추정 · 거래소 표본으로 지속 보정 예정');
    return badge + ' — ' + p.note;
  }

  function wsSyncButtons() {
    if (!WS) return;
    document.querySelectorAll('#wsGrade button[data-grade]').forEach(function (b) {
      var on = b.getAttribute('data-grade') === WS.grade;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    document.querySelectorAll('#wsPresets button[data-preset]').forEach(function (b) {
      b.classList.toggle('on', !WS.useCustom && b.getAttribute('data-preset') === WS.preset);
    });
    document.querySelectorAll('#wsMode button[data-mode]').forEach(function (b) {
      b.classList.toggle('on', WS.useCustom && b.getAttribute('data-mode') === WS.customMode);
    });
    document.querySelectorAll('#wsRuleFilter button[data-rfilter]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-rfilter') === WS.ruleFilter);
    });
  }

  function wsRender() {
    var W = wsW();
    if (!W || !WS) return;
    var out = wsComputeRegex();
    var ta = $('wsRegexOut'); if (ta) ta.value = out;
    var note = $('wsPresetNote'); if (note) note.textContent = wsPresetNoteText();
    var meta = $('wsRegexMeta');
    if (meta) {
      if (!out) {
        meta.innerHTML = '<span class="wsLenWarn">옵션을 1개 이상 체크하거나 위의 프리셋 버튼을 눌러 주세요.</span>';
      } else {
        var info = W.regexInfo(out);
        meta.innerHTML = '<span class="wsLen' + (info.warn ? ' over' : '') + '">' + info.length + '자</span>' +
          (info.warn
            ? ' <span class="wsLenWarn">⚠ ' + W.LEN_WARN + '자 초과 — 창고 검색창 글자 수 제한에 걸릴 수 있어요. 등급을 좁히거나 커스텀 옵션을 줄여 보세요.</span>'
            : ' <span class="muted">창고 검색창에 그대로 붙여넣기</span>');
      }
    }
    wsSyncButtons();
  }

  function wsBtnFrom(e, attr) {
    var t = e && e.target;
    while (t && t.getAttribute) {
      if (t.getAttribute(attr)) return t;
      t = t.parentNode;
    }
    return null;
  }

  function wsToast(msg, ok) {
    var t = $('wsToast'); if (!t) return;
    t.textContent = msg;
    t.className = 'wsToast show' + (ok === false ? ' err' : '');
    if (wsToastTimer) clearTimeout(wsToastTimer);
    wsToastTimer = setTimeout(function () { t.className = 'wsToast'; }, 2200);
  }

  function wsLegacyCopy(text, ok, bad) {
    try {
      var tmp = document.createElement('textarea');
      tmp.value = text;
      tmp.setAttribute('readonly', '');
      tmp.style.position = 'fixed'; tmp.style.top = '-1000px'; tmp.style.left = '0';
      document.body.appendChild(tmp);
      tmp.select();
      if (tmp.setSelectionRange) tmp.setSelectionRange(0, text.length);
      var done = document.execCommand && document.execCommand('copy');
      document.body.removeChild(tmp);
      if (done) ok(); else bad();
    } catch (e) { bad(); }
  }

  function wsCopyText(text, okMsg) {
    if (!text) { wsToast('복사할 정규식이 없어요. 옵션을 먼저 골라 주세요.', false); return; }
    var ok = function () { wsToast(okMsg || '복사 완료! 창고 검색창에 Ctrl+V 해보세요', true); };
    var bad = function () { wsToast('복사 실패 — 텍스트 박스를 길게 눌러 직접 복사해 주세요', false); };
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(ok, function () { wsLegacyCopy(text, ok, bad); });
      } else {
        wsLegacyCopy(text, ok, bad);
      }
    } catch (e) { wsLegacyCopy(text, ok, bad); }
  }

  function wsRenderRules() {
    var W = wsW();
    if (!W || !WS) return;
    var box = $('wsRulesList'); if (!box) return;
    var list = W.filterRules(WS.ruleFilter);
    var html = '';
    list.forEach(function (r) {
      html += '<div class="wsRule" data-rule-id="' + r.id + '">' +
        '<div class="wsRuleMain"><span class="wsRuleId">#' + r.id + '</span>' +
        '<span class="wsRuleText">' + esc(r.text) + '</span> ' +
        '<span class="wsRuleShort">' + esc(r.short) + '</span></div>' +
        '<div class="wsRuleSide"><span class="wsFrom" title="하한(매물 상위 90% 이상) ~카부터">하한 ' + r.p10 + '카부터</span>' +
        '<span class="wsTyp" title="보통(중앙값 P50)">보통 ' + r.p50 + '카</span>' +
        '<button type="button" class="wsRuleCopy" data-rule-copy="' + r.id + '" title="이 규칙의 창고 검색 정규식을 복사">📋 복사</button></div></div>';
    });
    box.innerHTML = html || '<div class="wsHint">해당하는 규칙이 없어요.</div>';
    var cnt = $('wsRuleCount'); if (cnt) cnt.textContent = list.length + ' / ' + W.MEASURED_RULES.length + '개';
  }

  function wsCardHtml(it) {
    var W = wsW();
    var j = it.judge || W.gradeWaystone(it), v = j.verdict;
    var h = '<div class="wsRes' + (v.matched ? '' : ' below') + '">';
    h += '<div class="wsResHead"><span class="wsResName">' + esc(it.name || '(이름 없음)') + '</span>' +
      '<span class="wsPill">경로석' + (it.grade ? ' · ' + esc(it.grade) : '') + '</span>' +
      (it.corrupted ? '<span class="wsPill wsCorrupt">타락</span>' : '') + '</div>';
    h += '<div class="wsResMeta">몬스터 레벨 ' + (it.monsterLevel == null ? '—' : it.monsterLevel) +
      ' · 아이템 레벨 ' + (it.itemLevel == null ? '—' : it.itemLevel) +
      ' · 부활 ' + (it.revives == null ? '—' : it.revives) + '회</div>';
    h += '<div class="wsBadgeRow"><span class="wsBadge' + (v.matched ? '' : ' below') + '">' + esc(v.badge) + '</span>' +
      '<span class="wsTag' + (v.matched ? '' : ' none') + '">' + esc(v.tag) + '</span></div>';
    if (j.tierNote) h += '<div class="wsTierNote">' + esc(j.tierNote) + '</div>';
    h += '<div class="wsStats">';
    W.STATS.forEach(function (st) {
      var val = it.stats[st.key];
      h += '<span class="wsStat' + (val == null ? ' zero' : '') + '">' + esc(st.label) + ' <b>' + (val == null ? '—' : (val + '%')) + '</b></span>';
    });
    h += '</div>';
    if (v.matched) {
      h += '<div class="wsHi">' +
        '<div><span class="wsHiLab">최고 보통가(P50)</span> <b>' + v.p50 + '카</b> <span class="wsHiSub">' + esc(j.bestByP50.text) + '</span></div>' +
        '<div><span class="wsHiLab">최고 하한가(P10)</span> <b>' + v.p10 + '카부터</b> <span class="wsHiSub">' + esc(j.bestByP10.text) + '</span></div>' +
        (j.bestByP50.ruleId !== j.bestByP10.ruleId ? '<div class="wsHiSub">※ 최고 보통가와 최고 하한가는 서로 다른 규칙에서 나왔어요.</div>' : '') +
        '</div>';
    }
    if (j.matched.length) {
      h += '<div class="wsSecTitle">매칭된 실측 규칙 상위 ' + j.top.length + '개 <span class="muted">(전체 ' + j.matched.length + '개 매칭)</span></div><ul class="wsRuleHits">';
      j.top.forEach(function (m) {
        var ev = m.evidence.map(function (e) { return e.label + ' ' + (e.value == null ? '—' : e.value + '%') + ' ≥ ' + e.min + '%'; }).join(', ');
        h += '<li><span class="wsHitId">#' + m.ruleId + '</span> <span class="wsHitText">' + esc(m.text) + '</span> ' +
          '<span class="wsHitVal">하한 ' + m.p10 + '카부터 · 보통 ' + m.p50 + '카</span>' +
          '<div class="wsHitEv">✓ ' + esc(ev) + '</div></li>';
      });
      h += '</ul>';
    }
    h += '<div class="wsGaps"><b>아쉬운 점</b> ' + (j.gaps.length ? esc(j.gaps.join(' · ')) : '없음') + '</div>';
    h += '<div class="wsRisks">';
    if (!it.risks.length) h += '<span class="wsRiskNone">감지된 위험·주의 키워드 없음</span>';
    it.dangers.forEach(function (r) { h += '<div class="wsRisk danger">🔴 <b>' + esc(r.label) + '</b> — ' + esc(r.text) + '</div>'; });
    it.cautions.forEach(function (r) { h += '<div class="wsRisk caution">🟡 <b>' + esc(r.label) + '</b> — ' + esc(r.text) + '</div>'; });
    h += '</div>';
    if (it.options.length) {
      h += '<details class="wsOpts"><summary>옵션 전체 보기 (' + it.options.length + '개)</summary><ul>';
      it.options.forEach(function (o) {
        h += '<li>' + (o.name ? '<span class="wsOptName">' + esc(o.name) + '</span>' : '') + esc(o.text) + '</li>';
      });
      h += '</ul></details>';
    }
    h += '</div>';
    return h;
  }

  function wsRenderResults() {
    var W = wsW();
    var out = $('wsResults'); if (!W || !out) return;
    var ta = $('wsPaste'), text = ta ? ta.value : '';
    if (!text.trim()) {
      out.innerHTML = '<p class="wsHint">경로석 텍스트를 붙여넣고 <b>🔎 판별</b>을 누르면 여기에 결과가 나와요. (인게임에서 <b>Ctrl+C</b> 또는 <b>Ctrl+Alt+C</b>)</p>';
      return;
    }
    var items = W.analyzeText(text);
    if (!items.length) {
      out.innerHTML = '<p class="wsHint warn">경로석 형식이 아니에요. <code>아이템 종류: 경로석</code> … <code>경로석 (15등급)</code> 형식으로 복사한 텍스트를 붙여넣어 주세요.</p>';
      return;
    }
    var html = '<div class="wsResultSummary">경로석 ' + items.length + '장 판별 · POE2WAY 실측 조건표(하한 P10 / 보통 P50) 대조</div>';
    items.forEach(function (it) { html += wsCardHtml(it); });
    out.innerHTML = html;
  }

  // 🧭 지도 특성 → 추천 세팅 (waystone.js analyzeMapGuide)
  var mgTimer = null;
  var mgDict = null, mgDictLoading = null;

  // poe2db.tw/kr 1.0 지도 속성 사전(data/map_mods.json)을 한 번만 비동기로 불러온다 — 실패해도 패턴 분석만으로 동작
  function mgLoadDict() {
    if (mgDict) return Promise.resolve(mgDict);
    if (mgDictLoading) return mgDictLoading;
    if (typeof fetch !== 'function' || typeof Promise === 'undefined') return Promise.resolve(null);
    mgDictLoading = fetchJSON(DATA + 'map_mods.json', true).then(function (d) {
      if (d && Array.isArray(d.entries)) { mgDict = d; return d; }
      return null;
    }).catch(function () { return null; });
    return mgDictLoading;
  }

  function mgEnsureDict() {
    if (mgDict || mgDictLoading) return;
    mgLoadDict().then(function (d) {
      var ta = $('mapGuideInput');
      if (d && ta && ta.value) mgRender();
    });
  }

  function mgRich(s) {
    return esc(s).replace(/`([^`]+)`/g, '<b class="mgEm">$1</b>');
  }

  function mgChipRow(label, arr, cls) {
    if (!arr || !arr.length) return '';
    var h = '<div class="mgLine"><span class="mgLab">' + esc(label) + '</span>';
    arr.forEach(function (x) { h += '<span class="mgChip ' + cls + '">' + mgRich(x) + '</span>'; });
    return h + '</div>';
  }

  function mgTabRow(role, t, isAlt) {
    if (!t) return '';
    return '<div class="mgTab"><span class="mgRole' + (isAlt ? ' alt' : '') + '">' + esc(role) + '</span>' +
      '<b>' + mgRich(t.name) + '</b>' +
      (t.detail ? '<span class="mgTabDetail">' + mgRich(t.detail) + '</span>' : '') + '</div>';
  }

  function mgCardHtml(r) {
    var h = '<div class="mgRes">';
    h += '<div class="mgHead"><span class="mgVerdict ' + esc(r.verdict.tone) + '">' + mgRich(r.verdict.label) + '</span><span class="mgTags">';
    r.tags.forEach(function (t) { h += '<span class="mgTag ' + esc(t.tone) + '">' + esc(t.label) + '</span>'; });
    h += '</span></div>';
    var dm = r.dictMatches || [];
    if (dm.length) {
      h += '<div class="mgBlock mgDictBlock"><div class="mgBlockTitle">📖 poe2db 1.0 사전 매칭</div>';
      dm.forEach(function (d) {
        h += '<div class="mgDict"><span class="mgDictCat">' + esc(d.category) + '</span>' +
          '<b class="mgDictName">' + esc(d.name) + '</b>';
        if (d.tags && d.tags.length) {
          h += '<span class="mgDictTags">' + d.tags.map(function (t) { return '<span class="mgTag info">' + esc(t) + '</span>'; }).join('') + '</span>';
        }
        h += '<div class="mgDictEffect">' + esc(d.effect) + '</div></div>';
      });
      h += '</div>';
    }
    var w = r.waystone || {};
    h += '<div class="mgBlock"><div class="mgBlockTitle">⚔️ 추천 경로석</div>';
    h += '<div class="mgTier">' + esc((w.tier || '') + (w.mods ? ' · ' + w.mods : '')) + '</div>';
    h += mgChipRow('우선 옵션', w.priority, 'want');
    h += mgChipRow('피할 옵션', w.avoid, 'avoid');
    if (w.advice) h += '<div class="mgAdvice">' + mgRich(w.advice) + '</div>';
    h += '</div>';
    var tb = r.tablets || { standard: [], alt: [] };
    h += '<div class="mgBlock"><div class="mgBlockTitle">📜 추천 서판 3장</div>';
    (tb.standard || []).forEach(function (t) { h += mgTabRow('정석', t, false); });
    (tb.alt || []).forEach(function (t) { h += mgTabRow('대체', t, true); });
    h += '</div>';
    h += '<div class="mgBlock"><div class="mgBlockTitle">⚠️ 주의 · 핵심 팁</div><ul class="mgTips">';
    (r.tips || []).forEach(function (t) { h += '<li class="' + esc(t.tone) + '">' + mgRich(t.text) + '</li>'; });
    h += '</ul></div>';
    h += '<div class="mgNote">💡 추천 경로석 옵션은 같은 탭의 <b>창고 검색 정규식 생성기</b>에서 같은 옵션으로 창고를 바로 걸러 낼 수 있어요.</div>';
    h += '</div>';
    return h;
  }

  function mgRender() {
    var W = wsW();
    var out = $('mapGuideOut'); if (!W || !out) return;
    mgEnsureDict();
    var ta = $('mapGuideInput');
    var text = ta ? ta.value : '';
    var r = W.analyzeMapGuide(text, mgDict);
    if (r.empty) {
      out.innerHTML = '<p class="wsHint">지도 특성을 붙여넣고 <b>🧭 분석하기</b>를 누르면 여기에 <b>추천 경로석 · 서판 3장 · 주의점</b>이 나와요. (인게임 아틀라스 지도 노드 설명을 그대로 복사·붙여넣기)</p>';
      return;
    }
    out.innerHTML = mgCardHtml(r);
  }

  function wsShow(view) {
    var market = view !== 'waystone';
    ['chartPanel', 'rankWrap'].forEach(function (id) { var el = $(id); if (el) el.hidden = !market; });
    var wp = $('waystonePanel'); if (wp) wp.hidden = market;
    var tm = $('tabMarket'), tw = $('tabWaystone');
    if (tm) { tm.classList.toggle('on', market); tm.setAttribute('aria-selected', market ? 'true' : 'false'); }
    if (tw) { tw.classList.toggle('on', !market); tw.setAttribute('aria-selected', !market ? 'true' : 'false'); }
    try {
      if (window.history && window.history.replaceState && typeof location !== 'undefined') {
        var base = location.pathname + location.search;
        window.history.replaceState(null, '', market ? base : base + '#waystone');
      }
    } catch (e) {}
    if (market) {
      try { draw(); } catch (e) {}
    } else {
      wsRender(); wsRenderRules(); wsRenderResults(); mgRender();
    }
  }

  function bindWaystone() {
    var W = wsW();
    if (!W) return;
    if (!WS) wsInitState();
    // HTML 의 기본 수치(input value)를 상태에 반영
    W.STATS.forEach(function (st) {
      var min = $('wsMin_' + st.key);
      if (min && min.value !== '' && isFinite(+min.value)) WS.custom[st.key].min = W.normalizeMin(min.value);
    });

    var tm = $('tabMarket'), tw = $('tabWaystone');
    if (tm) tm.onclick = function () { wsShow('market'); };
    if (tw) tw.onclick = function () { wsShow('waystone'); };

    var g = $('wsGrade');
    if (g) g.onclick = function (e) {
      var b = wsBtnFrom(e, 'data-grade'); if (!b) return;
      WS.grade = b.getAttribute('data-grade'); wsRender(); wsRenderRules();
    };
    var pr = $('wsPresets');
    if (pr) pr.onclick = function (e) {
      var b = wsBtnFrom(e, 'data-preset'); if (!b) return;
      WS.preset = b.getAttribute('data-preset'); WS.useCustom = false; wsRender();
    };
    var md = $('wsMode');
    if (md) md.onclick = function (e) {
      var b = wsBtnFrom(e, 'data-mode'); if (!b) return;
      WS.customMode = b.getAttribute('data-mode'); WS.useCustom = true; wsRender();
    };

    W.STATS.forEach(function (st) {
      var on = $('wsOn_' + st.key), min = $('wsMin_' + st.key);
      if (on) on.onchange = function () {
        WS.custom[st.key].on = !!on.checked;
        if (WS.custom[st.key].on) WS.useCustom = true;
        if (WS.custom[st.key].on && !wsCustomConds().length) WS.useCustom = false;
        wsRender();
      };
      if (min) min.oninput = function () {
        WS.custom[st.key].min = W.normalizeMin(min.value);
        if (WS.custom[st.key].on) { WS.useCustom = true; wsRender(); }
      };
    });
    var ex = $('wsExcludeDanger');
    if (ex) ex.onchange = function () { WS.excludeDanger = !!ex.checked; wsRender(); };
    var cp = $('wsCopy'); if (cp) cp.onclick = function () { wsCopyText(wsComputeRegex(), '복사 완료! 창고 검색창에 Ctrl+V 해보세요'); };

    var rf = $('wsRuleFilter');
    if (rf) rf.onclick = function (e) {
      var b = wsBtnFrom(e, 'data-rfilter'); if (!b) return;
      WS.ruleFilter = b.getAttribute('data-rfilter'); wsRenderRules(); wsSyncButtons();
    };
    var rl = $('wsRulesList');
    if (rl) rl.onclick = function (e) {
      var b = wsBtnFrom(e, 'data-rule-copy'); if (!b) return;
      var id = +b.getAttribute('data-rule-copy');
      var pat = W.buildRuleRegex(id, WS.grade, { excludeDanger: WS.excludeDanger });
      wsCopyText(pat, '#' + id + ' 규칙 정규식 복사 완료 (' + pat.length + '자)');
    };

    var an = $('wsAnalyze'); if (an) an.onclick = wsRenderResults;
    var clr = $('wsClear'); if (clr) clr.onclick = function () {
      var ta = $('wsPaste'); if (ta) ta.value = '';
      wsRenderResults();
      try { if (ta && ta.focus) ta.focus(); } catch (e) {}
    };
    var paste = $('wsPaste');
    if (paste) paste.oninput = function () {
      if (wsAnalyzeTimer) clearTimeout(wsAnalyzeTimer);
      wsAnalyzeTimer = setTimeout(wsRenderResults, 200);
    };
    document.querySelectorAll('.wsExBtn').forEach(function (b) {
      b.onclick = function () {
        var idx = +b.getAttribute('data-example');
        var exm = W.EXAMPLES[idx]; if (!exm) return;
        var ta = $('wsPaste'); if (ta) ta.value = exm.text;
        wsRenderResults();
      };
    });

    var mga = $('mapGuideAnalyze'); if (mga) mga.onclick = mgRender;
    var mgc = $('mapGuideClear'); if (mgc) mgc.onclick = function () {
      var ta = $('mapGuideInput'); if (ta) ta.value = '';
      mgRender();
      try { if (ta && ta.focus) ta.focus(); } catch (e) {}
    };
    var mgi = $('mapGuideInput');
    if (mgi) mgi.oninput = function () {
      if (mgTimer) clearTimeout(mgTimer);
      mgTimer = setTimeout(mgRender, 200);
    };
    document.querySelectorAll('.mgExBtn').forEach(function (b) {
      b.onclick = function () {
        var idx = +b.getAttribute('data-mg-example');
        var exm = W.MAP_GUIDE_EXAMPLES[idx]; if (!exm) return;
        var ta = $('mapGuideInput'); if (ta) ta.value = exm.text;
        mgRender();
      };
    });

    wsRender(); wsRenderRules(); wsRenderResults(); mgRender();
    mgLoadDict();
    try { if (typeof location !== 'undefined' && /waystone/.test(location.hash || '')) wsShow('waystone'); } catch (e) {}
  }

  function bind() {
    bindCollect();
    bindWaystone();
    var search = $('search');
    if (search) {
      search.oninput = searchNow;
      search.onkeydown = function (e) {
        if (e.isComposing || e.keyCode === 229) return;
        var box = $('results'), open = box.style.display !== 'none' && currentHits.length > 0;
        if (e.key === 'ArrowDown') { if (!open) return; e.preventDefault(); setActive(activeIdx < 0 ? 0 : (activeIdx + 1) % currentHits.length); }
        else if (e.key === 'ArrowUp') { if (!open) return; e.preventDefault(); setActive(activeIdx <= 0 ? currentHits.length - 1 : activeIdx - 1); }
        else if (e.key === 'Enter') { if (!open) return; e.preventDefault(); chooseHit(activeIdx >= 0 ? activeIdx : 0, e.altKey); }
        else if (e.key === 'Escape') { if (box.style.display !== 'none') { e.preventDefault(); closeHits(); } }
      };
    }
    var ci = $('catItems');
    if (ci) ci.onchange = function (e) {
      var id = e.target.value;
      if (!id) return;
      var it = ITEMS.find(function (x) { return x.id === id; });
      if (it) $('search').value = it.ko;
      closeHits();
      return pick(id, false);
    };
    document.addEventListener('mousedown', function (e) {
      var t = e.target;
      if (t === search || (t.closest && t.closest('#results'))) return;
      if ($('results').style.display !== 'none') closeHits();
    });
    document.querySelectorAll('[data-days]').forEach(function (b) {
      b.onclick = function () { applyChartDays(+b.dataset.days); return loadSeries(); };
    });
    var cbtn = $('custom');
    if (cbtn) cbtn.onclick = function () {
      var f = $('from').value, t = $('to').value;
      if (!f || !t) return;
      range = { from: Math.floor(new Date(f).getTime() / 1000), to: Math.floor(new Date(t).getTime() / 1000) };
      return loadSeries();
    };
    ['ovRate', 'ovExt', 'ovMa'].forEach(function (id) { var el = $(id); if (el) el.onchange = draw; });
    var fav = $('fav'); if (fav) fav.onclick = toggleFav;
    var srb = $('syncRefresh');
    if (srb) srb.onclick = function () { return manualRefresh(); };
    var rb = $('refreshBtn');
    if (rb) rb.onclick = function () {
      var msg = $('refreshMsg'); if (msg) msg.textContent = '새로고침 중…';
      return refreshAll().then(function () {
        if (msg) msg.textContent = '완료 (' + kstHM(META.latestTs) + ' 기준)';
      }).catch(function (e) { if (msg) msg.textContent = '실패: ' + e; });
    };
    document.querySelectorAll('[data-rkdays]').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('[data-rkdays]').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        rk.days = +b.dataset.rkdays;
        return loadRanking();
      };
    });
    document.querySelectorAll('[data-minvol]').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('[data-minvol]').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        rk.minVol = +b.dataset.minvol;
        return loadRanking();
      };
    });
    var both = $('rkBoth'); if (both) both.onchange = function () { rk.bothUp = both.checked ? 1 : 0; return loadRanking(); };
    var pull = $('rPull'); if (pull) pull.onchange = function () { rk.pullback = pull.checked ? 1 : 0; return loadRanking(); };
    var scalp = $('rkScalp'); if (scalp) scalp.onchange = function () { rk.scalp = scalp.checked ? 1 : 0; return loadRanking(); };
    document.querySelectorAll('[data-pbbase]').forEach(function (b) {
      b.onclick = function () { rk.pbBase = b.dataset.pbbase; return loadRanking(); };
    });
    var rr = $('rkRefresh'); if (rr) rr.onclick = function () { return refreshAll(); };
    document.querySelectorAll('#rankTable th[data-sort]').forEach(function (th) {
      th.onclick = function () {
        var k = th.dataset.sort;
        if (k === rk.sort && isToggleSort(k)) rk.dir = (rk.dir === 'asc' ? 'desc' : 'asc');
        else if (k !== rk.sort) { rk.sort = k; rk.dir = 'desc'; }
        return loadRanking();
      };
    });
    var ss = $('sortSel');
    if (ss) ss.onchange = function () { rk.sort = ss.value; rk.dir = 'desc'; return loadRanking(); };
    var sd = $('sortDir');
    if (sd) sd.onclick = function () { rk.dir = (rk.dir === 'asc' ? 'desc' : 'asc'); syncSortDirBtn(); return loadRanking(); };

    var tb = $('rankTable') && $('rankTable').querySelector('tbody');
    if (tb) tb.onclick = function (ev) {
      var tr = ev.target.closest ? ev.target.closest('tr') : null;
      if (!tr || !tr.dataset.id) return;
      var add = !!ev.altKey;
      if (!add) $('search').value = tr.dataset.ko || '';
      var p = pick(tr.dataset.id, add);
      var c = $('chart'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return p;
    };
    var cl = $('cardList');
    if (cl) {
      cl.onclick = function (ev) {
        var card = ev.target.closest ? ev.target.closest('.card') : null;
        if (!card || !card.dataset.id) return;
        $('search').value = card.dataset.ko || '';
        var p = pick(card.dataset.id, false);
        var c = $('chart'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return p;
      };
      cl.onkeydown = function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        var card = ev.target.closest ? ev.target.closest('.card') : null;
        if (!card || !card.dataset.id) return;
        if (ev.preventDefault) ev.preventDefault();
        $('search').value = card.dataset.ko || '';
        pick(card.dataset.id, false);
        var c = $('chart'); if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    }

    // desktop hover tooltip
    var chart = $('chart');
    if (chart) {
      chart.onmousemove = function (e) {
        if (e && e.pointerType === 'touch') return;
        if (!geom) return;
        var p = probe(e.clientX);
        if (!p) return;
        var tip = $('tip');
        tip.textContent = tipText(p);
        tip.style.display = 'block';
        placeTip(tip, e.clientX, e.clientY, p.rect);
      };
      chart.onmouseleave = function () { var t = $('tip'); if (t) t.style.display = 'none'; };

      // touch scrub -> fixed readout bar (not covered by the finger)
      if (chart.addEventListener) {
        var touching = false;
        chart.addEventListener('pointerdown', function (e) {
          if (e.pointerType === 'touch' || e.pointerType === 'pen') { touching = true; showReadout(e.clientX); }
        });
        chart.addEventListener('pointermove', function (e) {
          if (touching) showReadout(e.clientX);
        });
        var endTouch = function () { if (touching) { touching = false; hideReadoutSoon(); } };
        chart.addEventListener('pointerup', endTouch);
        chart.addEventListener('pointercancel', endTouch);
      }
    }
    if (window.addEventListener) {
      window.addEventListener('resize', function () { draw(); });
    }
    if (typeof ResizeObserver !== 'undefined') {
      try {
        var ro = new ResizeObserver(function () { draw(); });
        var wrap = $('chartWrap');
        if (wrap) ro.observe(wrap);
      } catch (e) {}
    }
  }

  function applyChartDays(d) {
    document.querySelectorAll('[data-days]').forEach(function (x) {
      x.classList.toggle('on', +x.dataset.days === d);
    });
    var anchor = (META && META.latestTs) ? META.latestTs : Math.floor(Date.now() / 1000);
    range = d ? { from: anchor - d * 86400, to: anchor + 3600 } : { from: 0, to: anchor + 3600 };
  }

  function registerSW() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    try {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    } catch (e) {}
  }

  function init() {
    bind();
    return loadMeta().then(function () {
      return loadHoldings();
    }).then(function () {
      return loadRanking();
    }).then(function () {
      registerSW();
      return true;
    }).catch(function (e) {
      var sm = $('syncMeta');
      if (sm) { sm.className = 'meta warn'; sm.textContent = '데이터를 불러오지 못했습니다: ' + e; }
      throw e;
    });
  }

  window.App = {
    init: init, setCat: setCat, pick: pick, loadRanking: loadRanking, loadSeries: loadSeries,
    applyChartDays: applyChartDays, refreshAll: refreshAll, draw: draw, searchNow: searchNow,
    chooseHit: chooseHit, toggleFav: toggleFav, showReadout: showReadout, probe: probe,
    loadHoldings: loadHoldings, renderHoldings: renderHoldings, renderRecords: renderRecords, manualRefresh: manualRefresh,
    bindWaystone: bindWaystone, wsShow: wsShow, wsRender: wsRender, wsRenderResults: wsRenderResults, mgRender: mgRender,
    collectNow: collectNow, collectConfig: collectConfig, saveCollectConfig: saveCollectConfig,
    clearCollectConfig: clearCollectConfig, collectCooldownLeft: collectCooldownLeft,
    openCollectModal: openCollectModal, closeCollectModal: closeCollectModal, bindCollect: bindCollect,
    collectState: function () {
      return { collecting: collecting, job: collectJob ? { baseTs: collectJob.baseTs, startedAt: collectJob.startedAt, deadlineAt: collectJob.deadlineAt } : null };
    },
    collectLimits: function () {
      return { lockMs: COLLECT_LOCK_MS, pollStartMs: COLLECT_POLL_START_MS, pollEveryMs: COLLECT_POLL_EVERY_MS, pollMaxMs: COLLECT_POLL_MAX_MS,
        lsUrl: COLLECT_LS_URL, lsKey: COLLECT_LS_KEY, lsLast: COLLECT_LS_LAST };
    },
    holdStats: holdStats, lastPrice: lastPrice, holdOfItem: holdOfItem, guideFor: guideFor,
    holdMetrics: function (h) { return holdStats(h, lastPrice(seriesCache[h.sid] || []), META ? META.rateCh : null); },
    holdings: function () { return HOLD; }, holdup: function () { return { err: HOLD_ERR, bySid: holdBySid, byMarket: holdByMarket }; },
    guides: function () { return chartGuides; },
    state: function () { return { rk: rk, catSel: catSel, picked: picked, range: range, rankData: rankData, guides: chartGuides, geom: geom }; },
    _internals: function () { return { META: META, ITEMS: ITEMS, CATS: CATS, BYSID: BYSID }; }
  };

  if (typeof document !== 'undefined' && document.getElementById && window.__DLRJS_NO_AUTOINIT__ !== true) init();
})();
