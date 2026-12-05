import copy
from datetime import date

import numpy as np
import pytest
from fastapi.testclient import TestClient

from shared import contracts as C
from shared import fixtures
from server.decision import ideas as I
from server.decision import simulate as S
from server.decision import worlds as W

AS_OF = date(2026, 12, 5)


def case():
    return fixtures.load("case")


def test_contract_and_winner(real):
    d = real.decide(case(), as_of=AS_OF)
    C.Decision.model_validate(d)
    assert d["winner_id"] == "idea_plan3" and d["abstain"] is False
    assert d["n_futures"] == 1000 and d["n_worlds"] == 18
    assert d["trust"] == {"limit_cents": 2000000, "requested_cents": 4800000, "needs_human": True}
    for i in d["ideas"]:
        s = i["sim"]
        assert all(isinstance(s[k], int) for k in ("recovered_mean_cents", "recovered_p10_cents",
                                                    "recovered_p90_cents", "max_regret_cents"))
        assert 0 <= s["recovered_p10_cents"] <= s["recovered_p90_cents"] <= 4800000


def test_same_case_same_answer(real):
    a, b = real.decide(case(), as_of=AS_OF), real.decide(case(), as_of=AS_OF)
    assert a["winner_id"] == b["winner_id"]
    assert [i["sim"] for i in a["ideas"]] == [i["sim"] for i in b["ideas"]]


def test_key_question_from_the_math(real):
    kq = real.decide(case(), as_of=AS_OF)["key_question"]
    assert kq["assumption"] == "p_default" and kq["if_yes"] == "idea_plan3" and kq["if_no"] == "idea_disc10"
    assert 0.1 < kq["flips_at"] < 0.4
    assert kq["text"] == "Can Acme Corp survive the next 3 months?"


def test_slider_flips_into_abstain(real):
    low = real.decide(case(), {"p_default": 0.05}, as_of=AS_OF)
    high = real.decide(case(), {"p_default": 0.35}, as_of=AS_OF)
    assert low["winner_id"] == "idea_plan3" and not low["abstain"]
    assert high["abstain"] and high["winner_id"] is None and high["slider_winner_id"] == "idea_disc10"
    assert high["abstain_kind"] == "slider_flip"
    assert high["abstain_reason"].startswith("With your risk setting this is a close call.")
    assert "suggested_id" not in high


def test_disallowed_never_wins(real, monkeypatch):
    """A 25% discount that would win on value is still blocked by policy."""
    orig = I.fixed

    def with_big_discount(c, as_of):
        return orig(c, as_of) + [I.make("discount", c["invoice"]["amount_cents"], as_of, discount_pct=25,
                                        interval_days=1)]
    monkeypatch.setattr(I, "fixed", with_big_discount)
    from server.decision import assumptions as A
    for e in A.EFFECT.values():
        monkeypatch.setitem(e, "disc_accept", 1.0)
    d = real.decide(case(), {"p_default": 0.4}, as_of=AS_OF)
    big = next(i for i in d["ideas"] if i["idea_id"] == "idea_disc25")
    assert big["policy"]["allowed"] is False
    assert d["winner_id"] != "idea_disc25" and d.get("slider_winner_id") != "idea_disc25"


def test_abstain_rule_in_decide(real, monkeypatch):
    """Two ideas with identical economics are within $1,000 -> abstain."""
    orig = I.fixed

    def twins(c, as_of):
        a = orig(c, as_of)
        twin = copy.deepcopy(a[2])
        twin["idea_id"], twin["label"] = "idea_plan3b", "3-month plan (copy)"
        return a + [twin]
    monkeypatch.setattr(I, "fixed", twins)
    d = real.decide(case(), as_of=AS_OF)
    assert d["abstain"] and d["winner_id"] is None and d["abstain_kind"] == "near_tie"
    assert "within $1,000 of each other" in d["abstain_reason"]
    assert d["trust"]["needs_human"] is True


def test_values_finite_and_fast(real):
    import time
    t = time.time()
    d = real.decide(case(), as_of=AS_OF)
    assert time.time() - t < 2.0
    for i in d["ideas"]:
        assert np.isfinite(list(i["sim"].values())[:4]).all()


def test_futures_preview(real):
    d = real.decide(case(), as_of=AS_OF)
    for idea_id, paths in d["futures_preview"].items():
        assert 1 <= len(paths) <= 50
        for p in paths:
            assert p[0] == [0, 0]
            assert all(isinstance(x, int) for pt in p for x in pt)
            assert all(b[1] >= a[1] for a, b in zip(p, p[1:]))


def test_stored_and_logged(real):
    from server.ledger import api as ledger
    d = real.decide(case(), as_of=AS_OF)
    assert real.get_decision(d["decision_id"])["winner_id"] == d["winner_id"]
    types = [e["type"] for e in ledger.store().events()]
    assert "decision_made" in types and "policy_checked" in types and "human_asked" in types
    assert ledger.verify()["ok"]


def test_fast_mode(real):
    d = real.decide(case(), fast=True, as_of=AS_OF)
    C.Decision.model_validate(d)
    assert d["n_futures"] == 200 and (d["winner_id"] or d["abstain_reason"])


def test_signing_uses_stored_decision(real):
    """Anish's signing builds the intent from get_decision(): terms come from our stored idea."""
    from server.signing import api as signing
    d = real.decide(case(), as_of=AS_OF)
    intent = signing.create_intent(d["decision_id"], d["winner_id"])
    assert intent["total_cents"] == 3 * 1600000 and intent["terms"]["amount_each_cents"] == 1600000


def test_router(real):
    from server.main import app
    c = TestClient(app)
    d = c.post("/decide", json={"case_id": "case_4471"}).json()
    assert d["winner_id"] == "idea_plan3"
    assert c.get(f"/decisions/{d['decision_id']}").json()["decision_id"] == d["decision_id"]
    assert c.get("/decisions/dec_nope").status_code == 404
    flip = c.post("/decide", json={"case_id": "case_4471", "assumptions": {"p_default": 0.35}}).json()
    assert flip["abstain"] is True


def test_mock_unchanged(monkeypatch):
    monkeypatch.setenv("MOCK_DECISION", "1")
    from server.decision import api
    assert api.decide(case())["decision_id"] == "dec_9a1"
    assert api.get_decision("dec_9a1")["winner_id"] == "idea_plan3"


def test_real_policy_blocks_collections_for_loyal_customer(real, monkeypatch):
    monkeypatch.setenv("MOCK_POLICY", "0")
    d = real.decide(case(), as_of=AS_OF)
    coll = next(i for i in d["ideas"] if i["idea_id"] == "idea_coll")
    assert coll["policy"]["allowed"] is False
    assert coll["policy"]["violations"][0]["rule"] == "no_collections_loyal"
    assert d["winner_id"] == "idea_plan3"


def test_fit_on_synthetic_train_csv(real, tmp_path, monkeypatch):
    """The fit script on a small synthetic file in the dataset's shape (the real CSV is not in git)."""
    import pandas as pd
    from server.decision import fit, model
    rng = np.random.default_rng(0)
    n = 300
    inv = pd.date_range("2012-01-01", periods=n, freq="D")
    days = np.maximum(1, (rng.weibull(2.0, n) * 50)).round()
    df = pd.DataFrame({"countryCode": 391, "customerID": rng.choice(["A", "B", "C", "D"], n),
                       "invoiceNumber": [str(i) for i in range(n)], "InvoiceDate": inv.strftime("%Y-%m-%d"),
                       "InvoiceAmount": rng.uniform(10, 120, n).round(2), "Disputed": rng.choice(["Yes", "No"], n),
                       "PaperlessBill": rng.choice(["Paper", "Electronic"], n), "DaysToSettle": days,
                       "SettledDate": (inv + pd.to_timedelta(days, "D")).strftime("%Y-%m-%d"),
                       "DaysLate": np.maximum(0, days - 30)})
    src = tmp_path / "train.csv"
    df.to_csv(src, index=False)
    out = tmp_path / "model.json"
    p = fit.fit(src, out)
    assert p["model_version"] == "surv-weibull-v1" and 0 < p["conformal"]["q_log"] < 3
    monkeypatch.setattr(model, "MODEL_FILE", out)
    model.load.cache_clear()
    d = real.decide(case(), as_of=AS_OF)
    model.load.cache_clear()
    assert d["model_version"] == "surv-weibull-v1"
    assert "conformal" in d["ideas"][0]["sim"]["pay_interval"]["method"]
    C.Decision.model_validate(d)
