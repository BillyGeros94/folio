"""One update a night: the late start skips itself only when tonight's update has really succeeded."""
import io
import json
from datetime import datetime, timezone
from pathlib import Path

import yaml

from tools import tonight

ENV = {"GITHUB_REPOSITORY": "a/b", "GH_TOKEN": "secret-key", "GITHUB_RUN_ID": "9"}


def at(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def run(created, conclusion="success", number=1):
    return {"id": number, "created_at": created, "conclusion": conclusion}


def test_only_a_success_from_tonight_counts():
    now = at("2026-12-24T03:00:00")
    assert tonight.done([run("2026-12-23T22:30:38Z")], now)
    assert not tonight.done([run("2026-12-23T22:30:38Z", "cancelled")], now)
    assert not tonight.done([run("2026-12-23T22:30:38Z", None)], now)
    assert not tonight.done([run("2026-12-23T02:47:56Z")], now)               # last night's late one
    assert not tonight.done([run("2026-12-24T02:47:56Z", number=9)], now, "9")   # itself


def test_a_start_many_hours_late_still_belongs_to_the_same_night():
    assert tonight.done([run("2026-12-14T22:30:20Z")], at("2026-12-15T16:06:24"))
    assert not tonight.done([run("2026-12-14T22:30:20Z")], at("2026-12-15T22:31:00"))


def test_no_answer_means_the_update_runs(capsys):
    def broken(*args, **kwargs):
        raise OSError("no network")
    tonight.main(ENV, broken)
    out = capsys.readouterr()
    assert out.out == "done=no\n" and "secret-key" not in out.out + out.err


def test_the_answer_from_github(capsys):
    reply = json.dumps({"workflow_runs": [run("2026-12-23T22:30:38Z")]}).encode()
    tonight.main(ENV, lambda *a, **k: io.BytesIO(reply), at("2026-12-24T03:00:00"))
    assert capsys.readouterr().out == "done=yes\n"


def test_the_workflow_skips_every_working_step_and_nothing_else():
    flow = yaml.safe_load(Path(".github/workflows/update.yml").read_text(encoding="utf-8"))
    steps = {s.get("name") or s["uses"]: s.get("if", "") for s in flow["jobs"]["update"]["steps"]}
    skip = "steps.tonight.outputs.done != 'yes'"
    for name in ("actions/setup-python@v6", "Install", "Pull the data", "Update", "Push what changed",
                 "Summary (aggregate numbers only)", "Report to the analytics"):
        assert skip in steps[name], name
    assert steps["Is tonight's update already done?"] == "github.event_name == 'schedule'"     # by hand: always runs
    assert steps["Keep this schedule enabled"] == "always()"
