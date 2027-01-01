"""tests/test_sync_prices.py — scripts/sync_prices.py 빈 커밋 방지(조기 종료) 단위 테스트.

네트워크·실제 data/ 없이 임시 디렉터리에서 sync()를 돌린다 (stdlib unittest만 사용).
실행: python3 -m unittest discover -s tests -p 'test_*.py' -v
"""
import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "sync_prices.py"

DIVINE = "Metadata/Items/Currency/CurrencyModValues"
CHAOS = "Metadata/Items/Currency/CurrencyRerollRare"
WINDOW_HOURS = 4
NOW = 1798806000  # 고정 시각 (초)
END = (NOW // 3600 - 1) * 3600  # 마지막으로 완료된 정각
START = END - (WINDOW_HOURS - 1) * 3600
HOURS = [START + i * 3600 for i in range(WINDOW_HOURS)]

DICT = {
    "meta": {
        "category_order": ["기타"],
        "divine": DIVINE,
        "chaos": CHAOS,
        "start_ts": 1700000000,
    },
    "items": {
        "CurrencyModValues": {"ko": "신성한 오브", "en": "Divine Orb", "fee": 100, "cat": "기타"},
        "CurrencyRerollRare": {"ko": "카오스 오브", "en": "Chaos Orb", "fee": 100, "cat": "기타"},
        "TestItem": {"ko": "테스트 아이템", "en": "Test Item", "fee": 10, "cat": "기타"},
    },
}

DIGEST = {
    "markets": [{
        "league": "Conquerors of Wraeclast",
        "market_pair": [DIVINE, CHAOS],
        "volume_traded": {DIVINE: 10, CHAOS: 2500},
        "lowest_ratio": {DIVINE: 1, CHAOS: 240},
        "highest_ratio": {DIVINE: 1, CHAOS: 260},
    }]
}


def load_module():
    spec = importlib.util.spec_from_file_location("sync_prices_under_test", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def row(ts, div=1.0, ch=250.0):
    return [ts, div, div * 0.98, div * 1.02, 100.0, ch, 100.0, 500.0, 800.0]


class SyncPricesBase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.data = self.root / "data"
        self.series_dir = self.data / "series"
        self.ranking_dir = self.data / "ranking"
        self.series_dir.mkdir(parents=True)
        self.ranking_dir.mkdir(parents=True)
        self.dict_path = self.root / "dict.json"
        self.dict_path.write_text(json.dumps(DICT, ensure_ascii=False), encoding="utf-8")
        self.holdings = self.data / "holdings.json"
        self.holdings.write_text('{"items":[{"id":"h1","sid":"TestItem","qty":4}]}', encoding="utf-8")

        self.sp = load_module()
        self.sp.DATA = self.data
        self.sp.SERIES = self.series_dir
        self.sp.RANKING = self.ranking_dir
        self.sp.DICT_PATH = self.dict_path
        self.sp.SLEEP_SEC = 0
        self.fetch_calls = []

    def tearDown(self):
        self._tmp.cleanup()

    # ---- helpers ---------------------------------------------------------
    def write_series(self, sid, times):
        full = DIVINE if sid == "CurrencyModValues" else (CHAOS if sid == "CurrencyRerollRare" else "Metadata/Items/Test/" + sid)
        body = {"id": full, "sid": sid, "r": [row(ts) for ts in times]}
        path = self.series_dir / (sid + ".json")
        path.write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        return path

    def write_meta(self, hours, updated_ts=111, missing=None):
        meta = {
            "updatedAt": "2000-01-01T00:00:00+09:00",
            "updatedAtTs": updated_ts,
            "league": self.sp.LEAGUE,
            "source": self.sp.BASE + "/{ts}",
            "windowHours": WINDOW_HOURS,
            "firstTs": min(hours) if hours else None,
            "latestTs": max(hours) if hours else None,
            "hoursCount": len(hours),
            "hours": sorted(hours),
            "missing": sorted(missing or []),
            "rateTs": None,
            "rateCh": None,
            "categories": {"order": ["기타"], "counts": {"기타": 3}, "total": 3},
            "dict": {},
        }
        path = self.data / "meta.json"
        path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return path

    def make_fetch(self, result=("error", None, "HTTP 500")):
        def fake_fetch_hour(ts, retries=3):
            self.fetch_calls.append(ts)
            return result
        self.sp.fetch_hour = fake_fetch_hour

    def run_sync(self, **kw):
        buf = io.StringIO()
        with mock.patch.object(self.sp.time, "time", return_value=NOW), contextlib.redirect_stdout(buf):
            rc = self.sp.sync(window_hours=WINDOW_HOURS, **kw)
        return rc, buf.getvalue()

    def meta(self):
        return json.loads((self.data / "meta.json").read_text(encoding="utf-8"))

    # ---- tests -----------------------------------------------------------
    def test_no_new_data_and_no_prune_skips_write_and_rebuild(self):
        """ok==0 · 윈도우 이탈 0행 → write_series/rebuild 생략, meta.json updatedAt 그대로."""
        self.write_series("TestItem", HOURS)
        meta_path = self.write_meta(HOURS, updated_ts=111)
        series_before = (self.series_dir / "TestItem.json").read_bytes()
        meta_before = meta_path.read_bytes()
        self.make_fetch(("error", None, "should not be called"))

        rc, out = self.run_sync()

        self.assertEqual(rc, 0)
        self.assertEqual(self.fetch_calls, [], "todo가 비면 fetch_hour를 부르면 안 된다")
        self.assertEqual(meta_path.read_bytes(), meta_before, "meta.json이 다시 쓰이면 빈 커밋이 생긴다")
        self.assertEqual((self.series_dir / "TestItem.json").read_bytes(), series_before)
        self.assertIn("조기 종료", out)
        self.assertNotIn("완료:", out)

    def test_fetch_error_only_no_commit(self):
        """새 시간대가 todo에 있지만 오류(ok==0)만 있으면 조기 종료 → meta.json 유지."""
        self.write_series("TestItem", HOURS[:-1])
        meta_path = self.write_meta(HOURS[:-1], updated_ts=111)
        meta_before = meta_path.read_bytes()
        self.make_fetch(("error", None, "HTTP 500"))

        rc, out = self.run_sync()

        self.assertEqual(rc, 0)
        self.assertEqual(self.fetch_calls, [END])
        self.assertEqual(meta_path.read_bytes(), meta_before)
        self.assertIn("조기 종료", out)
        self.assertIn("오류 1", out)

    def test_recent_404_only_no_commit(self):
        """최근 시간대 404(아직 미공개)도 ok==0이면 조기 종료."""
        self.write_series("TestItem", HOURS[:-1])
        meta_path = self.write_meta(HOURS[:-1], updated_ts=111)
        meta_before = meta_path.read_bytes()
        self.make_fetch(("skip404", None, ""))

        rc, out = self.run_sync()

        self.assertEqual(rc, 0)
        self.assertEqual(meta_path.read_bytes(), meta_before)
        self.assertIn("조기 종료", out)

    def test_new_hour_ok_rebuilds_and_updates_meta(self):
        """ok>0이면 기존처럼 write_series/rebuild → meta.json updatedAtTs 갱신."""
        self.write_series("TestItem", HOURS[:-1])
        self.write_meta(HOURS[:-1], updated_ts=111)
        self.make_fetch(("ok", DIGEST, ""))

        rc, out = self.run_sync()

        self.assertEqual(rc, 0)
        self.assertEqual(self.fetch_calls, [END])
        m = self.meta()
        self.assertEqual(m["updatedAtTs"], NOW)
        self.assertEqual(m["hoursCount"], WINDOW_HOURS)
        self.assertIn(END, m["hours"])
        self.assertIsNotNone(m["rateCh"])
        self.assertIn("신규 ok 1h", out)
        self.assertTrue((self.data / "items.json").exists())
        self.assertTrue((self.ranking_dir / "7.json").exists())
        # 새 시간대 행이 새로 받은 시리즈(DIV·CH)에 추가됐다
        s = json.loads((self.series_dir / "CurrencyModValues.json").read_text(encoding="utf-8"))
        self.assertEqual([r[0] for r in s["r"]], [END])
        # 관측되지 않은 TestItem 시리즈는 그대로다
        t = json.loads((self.series_dir / "TestItem.json").read_text(encoding="utf-8"))
        self.assertEqual([r[0] for r in t["r"]], HOURS[:-1])
        # holdings.json은 건드리지 않는다
        self.assertEqual(self.holdings.read_text(encoding="utf-8"), '{"items":[{"id":"h1","sid":"TestItem","qty":4}]}')

    def test_pruned_window_rows_trigger_rebuild_even_with_ok_zero(self):
        """ok==0이어도 롤링 윈도우로 빠진 행이 있으면 rebuild(실제 데이터 변화)."""
        old_ts = START - 3600
        self.write_series("TestItem", [old_ts] + HOURS)
        self.write_meta([old_ts] + HOURS, updated_ts=111)
        self.make_fetch(("error", None, "should not be called"))

        rc, out = self.run_sync()

        self.assertEqual(rc, 0)
        self.assertEqual(self.fetch_calls, [])
        m = self.meta()
        self.assertEqual(m["updatedAtTs"], NOW)
        self.assertEqual(m["hoursCount"], WINDOW_HOURS)
        self.assertNotIn(old_ts, m["hours"])
        s = json.loads((self.series_dir / "TestItem.json").read_text(encoding="utf-8"))
        self.assertEqual([r[0] for r in s["r"]], HOURS)
        self.assertIn("신규 ok 0h", out)
        self.assertNotIn("조기 종료", out)

    def test_rebuild_only_always_rebuilds(self):
        """--rebuild 는 ok==0·이탈 0행이어도 강제로 write_series/rebuild."""
        self.write_series("TestItem", HOURS)
        self.write_meta(HOURS, updated_ts=111)
        self.make_fetch(("error", None, "should not be called"))

        rc, out = self.run_sync(rebuild_only=True)

        self.assertEqual(rc, 0)
        self.assertEqual(self.fetch_calls, [])
        self.assertEqual(self.meta()["updatedAtTs"], NOW)
        self.assertNotIn("조기 종료", out)

    def test_sleep_not_called_when_single_hour(self):
        """회귀 방지: 실제 fetch가 한 건이어도 정상 종료."""
        self.write_series("TestItem", HOURS[:-1])
        self.write_meta(HOURS[:-1], updated_ts=111)
        self.make_fetch(("ok", DIGEST, ""))
        with mock.patch.object(self.sp.time, "sleep") as sleeper:
            rc, _ = self.run_sync()
        self.assertEqual(rc, 0)
        sleeper.assert_not_called()


if __name__ == "__main__":
    unittest.main()
