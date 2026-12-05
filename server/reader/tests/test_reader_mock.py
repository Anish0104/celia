"""K0: with the reader mocked, /cases returns the Case fixture."""
from fastapi.testclient import TestClient

from server.main import app
from server.reader import api
from shared import contracts as C
from shared import fixtures

client = TestClient(app)
EMAIL = fixtures.text("emails/acme_attack.txt")


def test_post_cases_returns_case_fixture():
    r = client.post("/cases", json={"channel": "email", "raw_text": EMAIL})
    assert r.status_code == 200
    assert r.json() == fixtures.load("case")
    C.Case.model_validate(r.json())


def test_get_case_returns_case_fixture():
    r = client.get("/cases/case_4471")
    assert r.status_code == 200
    C.Case.model_validate(r.json())


def test_read_function_stub():
    case = api.read("email", EMAIL)
    assert case["invoice"]["amount_cents"] == 4800000
