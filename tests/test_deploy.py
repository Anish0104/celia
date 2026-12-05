"""Deployment settings: CORS_ORIGINS parsing and DATA_DIR for files the server writes."""
import json
import re

from server import main
from server.twin import api as twin


def test_cors_default_is_localhost(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    monkeypatch.delenv("FRONTEND_ORIGIN", raising=False)
    assert main.cors_origins() == (["http://localhost:3000"], None)


def test_cors_list_and_wildcard(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", " https://celia.vercel.app/ , https://*.vercel.app,http://localhost:3000")
    monkeypatch.delenv("FRONTEND_ORIGIN", raising=False)
    exact, regex = main.cors_origins()
    assert exact == ["http://localhost:3000", "https://celia.vercel.app"]
    assert re.match(regex, "https://celia-git-main-team.vercel.app")
    assert not re.match(regex, "https://vercel.app.evil.com") and not re.match(regex, "https://x.vercel.app.evil.com")


def test_twin_runs_go_to_data_dir_and_start_from_the_committed_ones(monkeypatch, tmp_path):
    committed = tmp_path / "repo_twin_runs.json"
    committed.write_text(json.dumps({"runs": [{"email": "acme_attack", "run_at": "t0"}]}))
    monkeypatch.setattr(twin, "RUNS_FILE", committed)
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "volume"))
    assert [r["run_at"] for r in twin.load_runs()] == ["t0"]  # fresh volume: the committed runs
    twin.save_run({"email": "cfo_wire", "run_at": "t1"})
    saved = json.loads((tmp_path / "volume" / "twin_runs.json").read_text())["runs"]
    assert [r["run_at"] for r in saved] == ["t0", "t1"]
    assert json.loads(committed.read_text())["runs"] == [{"email": "acme_attack", "run_at": "t0"}]  # repo untouched
