"""Every assumption the decision engine makes, in one place, so the UI and README can show them.

None of these are learned from data. The IBM sample dataset has no defaults and no offers, so default
risk and how customers respond to an offer are ASSUMPTIONS. We do not bet on one value: we score every
idea in a grid of worlds and pick the least-regret idea (docs/agents/NAVNEET.md §5).
"""

HORIZON_DAYS = 180          # cash after this does not count
TERMS_DAYS = 30             # assumed invoice terms (age at due date)
N_FUTURES = 1000
N_FUTURES_FAST = 200

# Grid of worlds: 3 x 3 x 2 = 18
P_DEFAULT = [0.02, 0.05, 0.10]        # chance the customer goes bust within the horizon
RESPONSE_EFFECT = ["low", "mid", "high"]  # how strongly the customer responds to an offer
COST_OF_CAPITAL = [0.05, 0.10]        # annual discount rate r

# What each response level means for each kind of idea.
EFFECT = {
    "low":  {"disc_accept": 0.35, "plan_delay_mean": 20.0, "plan_break": 0.15, "coll_rate": 0.55},
    "mid":  {"disc_accept": 0.55, "plan_delay_mean": 10.0, "plan_break": 0.08, "coll_rate": 0.65},
    "high": {"disc_accept": 0.75, "plan_delay_mean": 5.0,  "plan_break": 0.03, "coll_rate": 0.75},
}

# A customer who says they cannot pay now (asks for more time or a plan) is outside the dataset: in
# IBM's sample only 13 of 1,725 train invoices ever reached 30 days late, and all paid within days.
# For them the payment clock restarts at the request instead of assuming payment is imminent.
RENEW_ON_REQUEST = True

# A customer who asked for more time and gets no offer pays later than the model's base case.
WAIT_STRETCH_MEDIAN = 2.5
WAIT_STRETCH_SIGMA = 0.6
STRETCH_REQUESTS = ("more_time", "payment_plan")

DISCOUNT_WINDOW_DAYS = 7
COLLECTIONS_START_DAYS = 7
COLLECTIONS_BASE_DAYS = 30
COLLECTIONS_EXTRA_MEAN_DAYS = 45
COLLECTIONS_FEE = 0.25
RELATIONSHIP_PENALTY_PER_YEAR = 0.01  # share of the invoice per year as customer (max 10 years)

# News: recent news naming clear distress (layoffs, bankruptcy, missed payments, ...) multiplies the
# default-risk levels of the grid. A rule we can show on screen, not a model output.
NEWS_WINDOW_DAYS = 30
NEWS_RISK_MULTIPLIER = 3.0
P_DEFAULT_CAP = 0.5
NEWS_RERUN_DEBOUNCE_SECONDS = 1.5

ABSTAIN_GAP_CENTS = 100_000  # top-2 max regret within $1,000 -> abstain
PREVIEW_PATHS = 50

# Placeholder survival model (docs/DATA.md §1) until data/ar_train.csv exists: log-normal
# days-to-settle with median ~45 and mean ~51 (Sidetrade's 51-day global average).
PLACEHOLDER_MEDIAN_DAYS = 45.0
PLACEHOLDER_MEAN_DAYS = 51.0


def as_dict() -> dict:
    return {k: v for k, v in globals().items() if k.isupper()}
