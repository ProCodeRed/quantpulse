import io
import os
import tempfile
import unittest
from datetime import date, timedelta

from fastapi.testclient import TestClient

os.environ["SECRET_KEY"] = "test-secret-quantpulse"
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
_tmp_artifacts = tempfile.mkdtemp(prefix="qp_artifacts_")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"
os.environ["MODEL_ARTIFACTS_DIR"] = _tmp_artifacts

from app.main import app  # noqa: E402


class QuantPulseAPITest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ctx = TestClient(app)
        cls.client = cls.ctx.__enter__()
        login = cls.client.post(
            "/api/auth/login",
            json={"email": "demo@quantpulse.ai", "password": "QuantPulse123!"},
        )
        assert login.status_code == 200, login.text
        cls.headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    @classmethod
    def tearDownClass(cls):
        cls.ctx.__exit__(None, None, None)
        if os.path.exists(_tmp_db.name):
            os.remove(_tmp_db.name)

    def test_health_and_overview(self):
        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertTrue(health.json()["active_model"])

        ov = self.client.get("/api/overview", headers=self.headers)
        self.assertEqual(ov.status_code, 200)
        self.assertGreaterEqual(ov.json()["total_symbols"], 5)
        self.assertIsNotNone(ov.json()["active_model"])

    def test_auth_required(self):
        self.assertEqual(self.client.get("/api/overview").status_code, 401)
        self.assertEqual(self.client.get("/api/models").status_code, 401)

    def test_analyze_and_backtest(self):
        an = self.client.get("/api/symbols/NVDA/analyze?days=80", headers=self.headers)
        self.assertEqual(an.status_code, 200)
        self.assertIn(an.json()["summary"]["signal"], ("BUY", "HOLD", "SELL"))
        self.assertGreater(len(an.json()["series"]), 30)

        bt = self.client.post(
            "/api/symbols/NVDA/backtest",
            headers=self.headers,
            json={"initial_capital": 10000, "min_confidence": 0.4, "lookback_days": 120},
        )
        self.assertEqual(bt.status_code, 200)
        self.assertGreater(len(bt.json()["equity_curve"]), 30)

    def test_csv_upload_auto_retrain_and_model_registry(self):
        # Generate 85 valid OHLCV rows for a custom ticker
        lines = ["Date,Open,High,Low,Close,Volume"]
        price = 100.0
        start = date.today() - timedelta(days=130)
        for i in range(85):
            d = start + timedelta(days=i)
            o = round(price, 2)
            c = round(price * (1 + (0.015 if i % 6 < 3 else -0.011)), 2)
            h = round(max(o, c) * 1.01, 2)
            l = round(min(o, c) * 0.99, 2)
            lines.append(f"{d.isoformat()},{o},{h},{l},{c},1500000")
            price = c
        csv_bytes = "\n".join(lines).encode("utf-8")

        upload = self.client.post(
            "/api/data/upload-csv",
            headers=self.headers,
            data={"ticker": "INFY.NS", "name": "Infosys Ltd", "market": "NSE", "currency": "INR", "auto_retrain": "true"},
            files={"file": ("infy.csv", io.BytesIO(csv_bytes), "text/csv")},
        )
        self.assertEqual(upload.status_code, 200, upload.text)
        self.assertEqual(upload.json()["rows_ingested"], 85)
        self.assertTrue(upload.json()["retrained"])

        # Train another algorithm explicitly and test activation/rollback
        trained = self.client.post(
            "/api/models/train",
            headers=self.headers,
            json={"algorithm": "gradient_boosting", "horizon_days": 5, "force_promote": True},
        )
        self.assertEqual(trained.status_code, 200, trained.text)
        self.assertTrue(trained.json()["promoted"])

        models = self.client.get("/api/models", headers=self.headers).json()
        self.assertGreaterEqual(len(models), 3)
        older_id = models[-1]["id"]
        activated = self.client.post(f"/api/models/{older_id}/activate", headers=self.headers)
        self.assertEqual(activated.status_code, 200)
        self.assertTrue(activated.json()["is_active"])

        # Export CSV check
        exp = self.client.get("/api/symbols/INFY.NS/export.csv", headers=self.headers)
        self.assertEqual(exp.status_code, 200)
        self.assertIn("text/csv", exp.headers["content-type"])

    def test_portfolio_crud_and_export(self):
        pf = self.client.get("/api/portfolio", headers=self.headers)
        self.assertEqual(pf.status_code, 200)
        self.assertGreaterEqual(pf.json()["total_positions"], 3)

        added = self.client.post(
            "/api/portfolio",
            headers=self.headers,
            json={"ticker": "MSFT", "shares": 5, "avg_buy_price": 350.0, "notes": "Test swing"},
        )
        self.assertEqual(added.status_code, 201, added.text)
        msft = [p for p in added.json()["positions"] if p["ticker"] == "MSFT"][-1]
        self.assertTrue(msft["has_ml_data"])
        self.assertIn(msft["signal"], ("BUY", "HOLD", "SELL"))

        updated = self.client.patch(
            f"/api/portfolio/{msft['id']}",
            headers=self.headers,
            json={"shares": 8, "avg_buy_price": 345.0},
        )
        self.assertEqual(updated.status_code, 200)
        self.assertTrue(any(p["id"] == msft["id"] and p["shares"] == 8 for p in updated.json()["positions"]))

        exp = self.client.get("/api/portfolio/export.csv", headers=self.headers)
        self.assertEqual(exp.status_code, 200)
        self.assertIn("text/csv", exp.headers["content-type"])

        deleted = self.client.delete(f"/api/portfolio/{msft['id']}", headers=self.headers)
        self.assertEqual(deleted.status_code, 204)

    def test_market_feed_routing_us_and_india(self):
        from unittest.mock import patch
        from app import market_feed
        from app.config import settings

        feeds = self.client.get("/api/portfolio/feeds", headers=self.headers)
        self.assertEqual(feeds.status_code, 200)
        self.assertIn("us_feed", feeds.json())
        self.assertIn("india_feed", feeds.json())

        orig_fh, orig_td = settings.FINNHUB_API_KEY, settings.TWELVEDATA_API_KEY
        try:
            settings.FINNHUB_API_KEY = "demo-fh"
            settings.TWELVEDATA_API_KEY = "demo-td"
            market_feed._QUOTE_CACHE.clear()

            with patch.object(market_feed, "_fetch_finnhub", return_value=market_feed.LiveQuote(210.5, 209.0, "finnhub_live")) as m_fh, \
                 patch.object(market_feed, "_fetch_twelvedata", return_value=market_feed.LiveQuote(1250.0, 1245.0, "twelvedata_live")) as m_td:
                us_q = market_feed.fetch_quote("AAPL")
                in_q = market_feed.fetch_quote("RELIANCE.NS")
                self.assertEqual(us_q.source, "finnhub_live")
                self.assertEqual(in_q.source, "twelvedata_live")
                m_fh.assert_called_once_with("AAPL")
                m_td.assert_called_once_with("RELIANCE.NS")
        finally:
            settings.FINNHUB_API_KEY, settings.TWELVEDATA_API_KEY = orig_fh, orig_td
            market_feed._QUOTE_CACHE.clear()


if __name__ == "__main__":
    unittest.main()
