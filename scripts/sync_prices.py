#!/usr/bin/env python3
"""PoE2 currency-exchange hourly price sync -> static JSON (stdlib only).

Data source (same official endpoint as the desktop chart):
  https://web.poecdn.com/api/currency-exchange/poe2/{unix_hour_ts}

Run hourly by .github/workflows/update.yml, or manually:
  python3 scripts/sync_prices.py               # incremental sync (fetch only new hours)
  python3 scripts/sync_prices.py --rebuild     # no network: rebuild derived JSON only
  python3 scripts/sync_prices.py --max-fetch 50 --window-hours 336

Incremental design
  * data/series/{sid}.json is the single rolling store: one row per hour
      [ts, div, divLow, divHigh, volDivItem, ch, volChItem, divVolCur, chVolCur]
      (avg = volume-weighted average price; volItem = volume_traded[item] (chart bars),
       volCur = volume_traded[currency] (ranking volume, same column the desktop chart ranks on))
  * meta.json keeps the list of collected hours ("hours") and known-empty hours
    ("missing"), so an hour already present is never fetched again.
  * Hours older than WINDOW_HOURS (default 336 = 14 days) drop off at the head.
  * Empty-commit guard: if this run fetched nothing (stats["ok"] == 0) and the rolling
    window dropped no rows/entries either, write_series()/rebuild() are skipped and the
    script exits early. rebuild() stamps meta.json updatedAt with the current time, so
    without this guard every trigger (e.g. every 5–15 minutes) would commit an otherwise
    unchanged meta.json and redeploy GitHub Pages. (--rebuild always rebuilds.)

Derived files (rebuilt on every sync, all relative paths for GitHub Pages):
  data/meta.json               sync time (KST), window, rate 1D->CH, categories, 728-item dict
  data/items.json              items seen in the retained window (id, ko, en, fee, cat)
  data/ranking/{1,3,7,0}.json  per-item ranking metrics for the window (client filters/sorts)
  data/series/{sid}.json       per-item hourly series (lazy-fetched by the page)
"""
import argparse
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

LEAGUE = "Conquerors of Wraeclast"
BASE = "https://web.poecdn.com/api/currency-exchange/poe2"
START_TS = 1797022800  # 2026-12-12 06:00 KST (league start)
SLEEP_SEC = 0.35
USER_AGENT = "poe2-price-chart-sync/1.0"
DIVINE = "Metadata/Items/Currency/CurrencyModValues"
CHAOS = "Metadata/Items/Currency/CurrencyRerollRare"
CUR_NAME = {DIVINE: "DIV", CHAOS: "CH"}
CAT_OTHER = "기타"
WINDOW_HOURS = 336  # 14 days rolling
RANK_DAYS = (1, 3, 7, 0)
RANK_MIN_PTS = {1: 12, 3: 30, 7: 60, 0: 96}

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SERIES = DATA / "series"
RANKING = DATA / "ranking"
DICT_PATH = Path(__file__).resolve().parent / "dict.json"

# ranking row column order (keep in sync with ranking.js)
COLS = ("sid", "ptsDiv", "ptsCh", "divChg", "chChg", "r2", "slope", "mdd",
        "lastDiv", "lastCh", "pb72Div", "pb72Ch", "peak72Div", "peak72Ch",
        "volDPerDay", "volChPerDay", "score", "rawDivChg", "rawChChg",
        "rawVolD", "rawVolCh", "upPos", "volChPerDayNorm")


def log(*a):
    print(*a, flush=True)


# ------------------------------------------------------------------ dict
def load_dict():
    d = json.loads(DICT_PATH.read_text(encoding="utf-8"))
    meta = d["meta"]
    items = d["items"]
    order = list(meta.get("category_order") or [])
    counts = {c: 0 for c in order}
    for sid, e in items.items():
        c = e.get("cat", CAT_OTHER)
        counts[c] = counts.get(c, 0) + 1
    return {"order": order, "counts": counts, "total": len(items), "items": items,
            "divine": meta.get("divine", DIVINE), "chaos": meta.get("chaos", CHAOS),
            "start_ts": meta.get("start_ts", START_TS)}


# ------------------------------------------------------------------ fetch/parse
def fetch_hour(ts, retries=3):
    """(status, data|None, note). 429: Retry-After / exponential backoff. 404: skip."""
    url = f"{BASE}/{ts}"
    delay = 1.5
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return "ok", json.loads(r.read().decode("utf-8")), ""
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return "skip404", None, "HTTP 404 (점검/미공개 시간대)"
            if e.code == 429 and attempt < retries:
                wait = delay
                ra = e.headers.get("Retry-After") if e.headers else None
                if ra and ra.strip().isdigit():
                    wait = max(wait, int(ra))
                wait = min(wait, 30)
                log(f"  429 -> {wait}s 대기 후 재시도 ({attempt + 1}/{retries})")
                time.sleep(wait)
                delay *= 2
                continue
            if e.code >= 500 and attempt < retries:
                time.sleep(delay)
                delay *= 2
                continue
            return "error", None, f"HTTP {e.code}"
        except (urllib.error.URLError, TimeoutError, ValueError, OSError) as e:
            if attempt < retries:
                time.sleep(delay)
                delay *= 2
                continue
            return "error", None, f"{type(e).__name__}: {e}"
    return "error", None, "재시도 소진"


def parse_markets(data):
    """Digest JSON -> rows (item, cur, avg, low, high, vi, vc). Same as the desktop chart.

    Only DIV/CH pair markets. avg = volume-weighted average (vol_cur / vol_item).
    Extremes = min/max of lowest_ratio and highest_ratio.
    """
    rows = []
    for m in data.get("markets", []):
        if m.get("league") != LEAGUE:
            continue
        pair = m.get("market_pair") or []
        if len(pair) != 2:
            continue
        a, b = pair
        if a in CUR_NAME and b in CUR_NAME:
            item, cur_path = DIVINE, CHAOS
        elif a in CUR_NAME:
            item, cur_path = b, a
        elif b in CUR_NAME:
            item, cur_path = a, b
        else:
            continue
        vol = m.get("volume_traded") or {}
        vi, vc = vol.get(item), vol.get(cur_path)
        if not vi or not vc:
            continue
        avg = vc / vi
        extremes = []
        for key in ("lowest_ratio", "highest_ratio"):
            r = m.get(key) or {}
            if r.get(item) and r.get(cur_path) is not None:
                extremes.append(r[cur_path] / r[item])
        low = min(extremes) if extremes else None
        high = max(extremes) if extremes else None
        rows.append((item, CUR_NAME[cur_path], avg, low, high, vi, vc))
        if item == DIVINE and cur_path == CHAOS and avg:
            rows.append((CHAOS, "DIV", 1 / avg,
                         1 / high if high else None, 1 / low if low else None, vc, vi))
            rows.append((DIVINE, "DIV", 1.0, 1.0, 1.0, vi, vi))
    return rows


def _sig(v, digits=4):
    """Display rounding with significant digits (same as the desktop chart)."""
    if v is None:
        return None
    try:
        return float(f"{v:.{digits}g}")
    except (TypeError, ValueError):
        return v


def _sig6(v):
    """Compact storage rounding for chart-only extremes (6 significant digits)."""
    if v is None:
        return None
    try:
        return float(f"{v:.6g}")
    except (TypeError, ValueError):
        return v


def _pullback_pct(last, peak):
    if last is None or not peak or peak <= 0 or last <= 0:
        return None
    v = (last / peak - 1.0) * 100.0
    if v > 0.0:
        v = 0.0
    return round(v, 2)


# ------------------------------------------------------------------ series store
def load_series():
    """-> {sid: {"id": full, "rows": {ts: [div, divLow, divHigh, volDiv, ch, volCh]}}}"""
    out = {}
    if not SERIES.is_dir():
        return out
    for p in sorted(SERIES.glob("*.json")):
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            continue
        sid = d.get("sid") or p.stem
        rows = {}
        for r in d.get("r", []):
            if not r:
                continue
            ts = int(r[0])
            vals = [r[i] if len(r) > i else None for i in range(1, 9)]
            rows[ts] = vals
        out[sid] = {"id": d.get("id") or sid, "rows": rows}
    return out


def merge_hour(series, ts, rows):
    """Insert parsed rows of one hour into the in-memory series map."""
    for item, cur, avg, low, high, vi, vc in rows:
        sid = item.rsplit("/", 1)[-1]
        ent = series.get(sid)
        if ent is None:
            ent = {"id": item, "rows": {}}
            series[sid] = ent
        r = ent["rows"].get(ts)
        if r is None:
            r = [None] * 8
            ent["rows"][ts] = r
        if cur == "DIV":
            r[0] = avg
            r[1] = _sig6(low)
            r[2] = _sig6(high)
            r[3] = vi
            r[6] = vc
        else:
            r[4] = avg
            r[5] = vi
            r[7] = vc


def write_series(series):
    SERIES.mkdir(parents=True, exist_ok=True)
    keep = set()
    for sid, ent in sorted(series.items()):
        rows = ent["rows"]
        if not rows:
            continue
        keep.add(sid + ".json")
        arr = []
        for ts in sorted(rows):
            r = rows[ts]
            arr.append([ts] + list(r))
        body = json.dumps({"id": ent["id"], "sid": sid, "r": arr},
                          ensure_ascii=False, separators=(",", ":"))
        path = SERIES / (sid + ".json")
        old = path.read_text(encoding="utf-8") if path.exists() else None
        if old != body:
            path.write_text(body, encoding="utf-8")
    for p in SERIES.glob("*.json"):
        if p.name not in keep:
            p.unlink()


# ------------------------------------------------------------------ ranking summary
def _summarize(kind, tsl, avgl, vll, pb_cut, win_start, end_ts):
    """Exact port of the desktop chart's per-(item,cur) summary."""
    p = 0.0
    for i in range(len(tsl)):
        if tsl[i] >= pb_cut and avgl[i] > p:
            p = avgl[i]
    peak72 = p if p > 0 else None
    i0 = 0
    nall = len(tsl)
    while i0 < nall and tsl[i0] < win_start:
        i0 += 1
    if i0:
        tsl = tsl[i0:]
        avgl = avgl[i0:]
        vll = vll[i0:]
    nn = len(tsl)
    if nn == 0:
        return {"n": 0, "chg": None, "vol": 0.0, "last": None,
                "r2": 0.0, "slope": 0.0, "mdd": 0.0, "peak72": peak72}
    vsum = sum(vll)
    if nn >= 6:
        start_med = sorted(avgl[:3])[1]
        end_med = sorted(avgl[-3:])[1]
    else:
        start_med = avgl[0]
        end_med = avgl[-1]
    chg = (end_med / start_med - 1.0) * 100.0 if start_med > 0 else None
    res = {"n": nn, "chg": chg, "vol": vsum, "last": avgl[-1], "peak72": peak72}
    if kind != "DIV":
        return res
    sx = sy = sxx = sxy = syy = 0.0
    peak = 0.0
    dd_min = 0.0
    for i in range(nn):
        x = (tsl[i] - end_ts) / 3600.0
        a = avgl[i]
        y = math.log(a)
        sx += x
        sy += y
        sxx += x * x
        sxy += x * y
        syy += y * y
        if a > peak:
            peak = a
        dd = (a / peak - 1.0) * 100.0
        if dd < dd_min:
            dd_min = dd
    denx = nn * sxx - sx * sx
    deny = nn * syy - sy * sy
    if denx > 1e-12 and deny > 1e-18:
        cov = nn * sxy - sx * sy
        slope = cov / denx
        r2 = (cov * cov) / (denx * deny)
        if r2 > 1.0:
            r2 = 1.0
    else:
        slope = 0.0
        r2 = 0.0
    res.update(r2=r2, slope=slope, mdd=dd_min, peak72=peak72)
    return res


def build_ranking_file(series, days):
    """Precompute every item's summary for one period (unfiltered, show_all base).

    Mirrors price_chart.compute_ranking(show_all=1, limit=0, min_vol_d=0,
    both_up=0, pullback=0, pb_base="div", sort="score") rows, plus raw fields the
    browser needs to apply filters and sorting.
    """
    items = sorted(series.items(), key=lambda kv: kv[1]["id"])
    min_ts = max_ts = None
    total_rows = 0
    ts_seen = set()
    for _sid, ent in items:
        for ts, r in ent["rows"].items():
            if min_ts is None or ts < min_ts:
                min_ts = ts
            if max_ts is None or ts > max_ts:
                max_ts = ts
            if r[0] is not None:
                total_rows += 1
            if r[4] is not None:
                total_rows += 1
            ts_seen.add(ts)
    if min_ts is None or max_ts is None or not total_rows:
        return {"days": days, "windowStart": None, "windowEnd": None, "minPts": 0,
                "spanDays": 0.0, "distinctHours": 0, "totalRows": 0,
                "cols": list(COLS), "rows": []}

    end_ts = max_ts
    start_ts = end_ts - days * 86400 if days > 0 else min_ts
    win_start = max(start_ts, min_ts) if days > 0 else min_ts
    pb_cut = end_ts - 72 * 3600
    fetch_start = min(win_start, max(min_ts, pb_cut))
    distinct_hours = sum(1 for t in ts_seen if win_start <= t <= end_ts)
    base_min = RANK_MIN_PTS.get(days, 12)
    min_pts = max(3, min(base_min, int(distinct_hours * 0.5)))
    span_days = max(1.0 / 24.0, (end_ts - win_start) / 86400.0)

    base_sids = {DIVINE.rsplit("/", 1)[-1], CHAOS.rsplit("/", 1)[-1]}
    out_rows = []
    for sid, ent in items:
        if sid in base_sids:
            # 같은 계산의 compute_ranking 은 기준 화폐(DIV/CH)를 그룹에서 빼므로
            # 전량 표시(show_all)에서도 수치가 모두 비어 있는 행으로만 들어간다.
            out_rows.append([sid, 0, 0, None, None, None, None, None, None, None,
                             None, None, None, None, None, None, None,
                             None, None, None, None, 0, 0.0])
            continue
        rows = ent["rows"]
        # per-kind observation arrays within [fetch_start, end_ts], avg > 0
        d_ts, d_avg, d_vol = [], [], []
        c_ts, c_avg, c_vol = [], [], []
        for ts in sorted(rows):
            if ts < fetch_start or ts > end_ts:
                continue
            r = rows[ts]
            if r[0] is not None and r[0] > 0:
                d_ts.append(ts)
                d_avg.append(r[0])
                d_vol.append(r[6] or 0)   # vol_cur (currency volume) — ranking volume column
            if r[4] is not None and r[4] > 0:
                c_ts.append(ts)
                c_avg.append(r[4])
                c_vol.append(r[7] or 0)   # vol_cur
        d = _summarize("DIV", d_ts, d_avg, d_vol, pb_cut, win_start, end_ts) if d_ts else None
        ch = _summarize("CH", c_ts, c_avg, c_vol, pb_cut, win_start, end_ts) if c_ts else None
        has_d = bool(d and d.get("n", 0) > 0)
        has_ch = bool(ch and ch.get("n", 0) > 0)
        pts_div = d["n"] if d else 0
        pts_ch = ch["n"] if ch else 0
        div_chg = d["chg"] if has_d else None
        ch_chg = ch["chg"] if has_ch else None
        vol_d = (d["vol"] / span_days) if has_d else 0.0
        peak72_div = d.get("peak72") if has_d else None
        peak72_ch = ch.get("peak72") if has_ch else None
        pb72_div = _pullback_pct(d["last"], peak72_div) if has_d else None
        pb72_ch = _pullback_pct(ch["last"], peak72_ch) if has_ch else None
        up_pos = bool(has_d and d["slope"] > 0 and d["chg"] is not None and d["chg"] > 0)
        if up_pos:
            gain = min(d["chg"], 500.0)
            hold = max(0.2, 1.0 - abs(d["mdd"]) / 100.0)
            score = gain * d["r2"] * hold
        elif has_d:
            score = 0.0
        else:
            score = None
        vol_ch_norm = round(ch["vol"] / span_days, 1) if ch is not None else 0.0
        out_rows.append([
            sid,
            pts_div, pts_ch,
            round(div_chg, 2) if div_chg is not None else None,
            round(ch_chg, 2) if ch_chg is not None else None,
            round(d["r2"], 3) if has_d else None,
            round(d["slope"], 5) if has_d else None,
            round(d["mdd"], 2) if has_d else None,
            _sig(d["last"]) if has_d else None,
            _sig(ch["last"]) if has_ch else None,
            pb72_div, pb72_ch,
            _sig(peak72_div) if peak72_div is not None else None,
            _sig(peak72_ch) if peak72_ch is not None else None,
            round(vol_d, 1) if has_d else None,
            round(ch["vol"] / span_days, 1) if has_ch else None,
            round(score, 2) if score is not None else None,
            div_chg, ch_chg,
            vol_d if has_d else None,
            ch["vol"] / span_days if has_ch else None,
            1 if up_pos else 0,
            vol_ch_norm,
        ])
    return {"days": days, "windowStart": win_start, "windowEnd": end_ts,
            "minPts": min_pts, "spanDays": round(span_days, 3),
            "distinctHours": distinct_hours, "totalRows": total_rows,
            "cols": list(COLS), "rows": out_rows}


# ------------------------------------------------------------------ derived files
def write_json(path, obj, compact=True):
    path.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(obj, ensure_ascii=False,
                      separators=(",", ":") if compact else (",", ": "))
    old = path.read_text(encoding="utf-8") if path.exists() else None
    if old != body:
        path.write_text(body, encoding="utf-8")
        return True
    return False


def rebuild(series, meta_state, window_hours):
    """Write meta.json, items.json, ranking/*.json from the in-memory series."""
    dic = load_dict()
    did = dic["divine"]
    items_map = dic["items"]
    hour_keys = sorted({ts for ent in series.values() for ts in ent["rows"]})
    hours = meta_state.get("hours") or []
    missing = meta_state.get("missing") or []
    first_ts = hour_keys[0] if hour_keys else None
    last_ts = hour_keys[-1] if hour_keys else None

    # items observed in the window, ordered by full metadata path (same order as the desktop /api/items).
    # Names/fees/categories come from meta.dict so only the id strings are stored here.
    observed = sorted(series.values(), key=lambda e: e["id"])
    items_out = [ent["id"] for ent in observed]

    # latest 1D->CH rate (from the DIVINE series' CH column)
    div_sid = did.rsplit("/", 1)[-1]
    rate_ts = rate_ch = None
    dent = series.get(div_sid)
    if dent:
        for ts in sorted(dent["rows"]):
            v = dent["rows"][ts][4]
            if v is not None:
                rate_ts, rate_ch = ts, v

    dict_compact = {}
    for sid, e in items_map.items():
        dict_compact[sid] = [e.get("ko", sid), e.get("en", sid), e.get("fee"), e.get("cat", CAT_OTHER)]

    now = int(time.time())
    updated = time.strftime("%Y-%m-%dT%H:%M:%S+09:00", time.gmtime(now + 9 * 3600))

    meta = {
        "updatedAt": updated,
        "updatedAtTs": now,
        "league": LEAGUE,
        "source": BASE + "/{ts}",
        "windowHours": window_hours,
        "firstTs": first_ts,
        "latestTs": last_ts,
        "hoursCount": len(hour_keys),
        "hours": hours,
        "missing": missing,
        "rateTs": rate_ts,
        "rateCh": rate_ch,
        "categories": {"order": dic["order"], "counts": dic["counts"], "total": dic["total"]},
        "dict": dict_compact,
    }
    write_json(DATA / "meta.json", meta)
    write_json(DATA / "items.json", items_out)
    for days in RANK_DAYS:
        write_json(RANKING / f"{days}.json", build_ranking_file(series, days))
    return {"items": len(items_out), "hours": len(hour_keys), "firstTs": first_ts,
            "lastTs": last_ts, "rateCh": rate_ch}


# ------------------------------------------------------------------ main sync
def sync(window_hours=WINDOW_HOURS, max_fetch=None, rebuild_only=False):
    now = int(time.time())
    latest = (now // 3600 - 1) * 3600  # last completed hour (digest is published after the hour)
    end = latest
    start = end - (window_hours - 1) * 3600
    dic = load_dict()
    if start < dic["start_ts"]:
        start = dic["start_ts"]

    series = load_series()
    meta_old = {}
    mp = DATA / "meta.json"
    if mp.exists():
        try:
            meta_old = json.loads(mp.read_text(encoding="utf-8"))
        except (ValueError, OSError):
            meta_old = {}
    hours = set(int(x) for x in (meta_old.get("hours") or []))
    missing = set(int(x) for x in (meta_old.get("missing") or []))
    # hours actually present in series count as collected even if meta was lost
    for ent in series.values():
        hours.update(ent["rows"].keys())

    # drop anything outside the rolling window
    pruned_rows = 0
    for ent in series.values():
        for ts in list(ent["rows"].keys()):
            if ts < start or ts > end:
                del ent["rows"][ts]
                pruned_rows += 1
    hours_kept = {t for t in hours if start <= t <= end}
    missing_kept = {t for t in missing if start <= t <= end}
    pruned_state = (len(hours) - len(hours_kept)) + (len(missing) - len(missing_kept))
    hours, missing = hours_kept, missing_kept

    todo = [ts for ts in range(end, start - 1, -3600) if ts not in hours and ts not in missing]
    if rebuild_only:
        todo = []
    if max_fetch is not None:
        todo = todo[:max_fetch]
    log(f"window {time.strftime('%Y-%m-%d %H:%M', time.gmtime(start + 9 * 3600))} ~ "
        f"{time.strftime('%Y-%m-%d %H:%M', time.gmtime(end + 9 * 3600))} KST "
        f"({window_hours}h) · collected {len(hours)}h · missing {len(missing)}h · to fetch {len(todo)}")

    stats = {"ok": 0, "skip404": 0, "error": 0, "rows": 0}
    for i, ts in enumerate(todo):
        status, data, note = fetch_hour(ts)
        if status == "ok" and data:
            rows = parse_markets(data)
            merge_hour(series, ts, rows)
            hours.add(ts)
            stats["ok"] += 1
            stats["rows"] += len(rows)
        elif status == "skip404":
            if ts > now - 48 * 3600:
                # very recent hour: may just not be published yet -> retry next run
                stats["error"] += 1
            else:
                missing.add(ts)
                stats["skip404"] += 1
        else:
            stats["error"] += 1
            log(f"  [{i + 1}/{len(todo)}] {ts} 오류: {note}")
        if (i + 1) % 20 == 0 or i + 1 == len(todo):
            log(f"  {i + 1}/{len(todo)} 처리 (ok {stats['ok']} · 404 {stats['skip404']} · 오류 {stats['error']})")
        if i + 1 < len(todo):
            time.sleep(SLEEP_SEC)

    # 빈 커밋 방지: 새 시간대(ok)도 없고 롤링 윈도우로 빠진 행·시간대 항목도 없으면
    # write_series()/rebuild()를 건너뛰고 조기 종료한다. rebuild()는 매번 meta.json의
    # updatedAt/updatedAtTs를 현재 시각으로 갱신하므로, 그대로 진행하면 데이터 변화가 없어도
    # 커밋과 Pages 재배포가 생긴다(트리거 간격을 5~15분으로 줄여도 실제 커밋은 새 시간대·
    # 윈도우 이탈이 생길 때만). --rebuild 는 강제 재생성이므로 예외.
    # 이번 실행에서 새로 404로 기록된 missing 은 다음 성공(ok>0) 실행 때 함께 저장된다.
    if not rebuild_only and stats["ok"] == 0 and pruned_rows == 0 and pruned_state == 0:
        log(f"조기 종료: 신규 ok 0h · 윈도우 이탈 0행 → 변경 없음, write_series/rebuild 생략 "
            f"(404 {stats['skip404']} · 오류 {stats['error']})")
        return 0

    # drop series that ended up empty
    series = {sid: ent for sid, ent in series.items() if ent["rows"]}
    write_series(series)
    info = rebuild(series, {"hours": sorted(hours), "missing": sorted(missing)}, window_hours)
    log(f"완료: 신규 ok {stats['ok']}h · 404 {stats['skip404']} · 오류 {stats['error']} · "
        f"행 {stats['rows']} · 보관 {info['hours']}h · 품목 {info['items']} · 1D→CH {info['rateCh']}")
    return 0


def main():
    ap = argparse.ArgumentParser(description="dlrjs PoE2 price sync")
    ap.add_argument("--window-hours", type=int, default=WINDOW_HOURS)
    ap.add_argument("--max-fetch", type=int, default=None)
    ap.add_argument("--rebuild", action="store_true", help="no network; rebuild derived JSON from series")
    a = ap.parse_args()
    return sync(window_hours=a.window_hours, max_fetch=a.max_fetch, rebuild_only=a.rebuild)


if __name__ == "__main__":
    sys.exit(main())
