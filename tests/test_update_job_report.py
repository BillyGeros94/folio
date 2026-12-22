"""The scheduled update's report: what is said, and that it can never stop the workflow."""
from tools import report


def test_a_good_and_a_failed_update():
    assert report.event("update", "success", 61.2) == {"kind": "job", "name": "update", "ok": True, "ms": 61200}
    assert report.event("update", "failure", 5, "Pull the data")["text"] == "stopped at: Pull the data"
    assert report.event("update", "cancelled")["text"] == "cancelled"


def test_a_network_problem_is_printed_not_raised(capsys):
    def broken(*args, **kwargs):
        raise OSError("no network")
    assert report.send({"kind": "job"}, "secret-key", broken) is False
    assert report.failed_step({"GITHUB_REPOSITORY": "a/b", "GITHUB_RUN_ID": "1", "GH_TOKEN": "x"}, broken) == ""
    assert "secret-key" not in capsys.readouterr().out


def test_without_the_key_nothing_is_sent(monkeypatch):
    monkeypatch.setattr(report, "send", lambda *a: (_ for _ in ()).throw(AssertionError("sent")))
    report.main(["update", "success"], {})
