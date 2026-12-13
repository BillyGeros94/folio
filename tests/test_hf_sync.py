"""tools/hf_sync.py with a local folder for the dataset (D106): a pull restores every stored file with its exact
modified time (the fingerprints read them); a push sends only the packs that changed; the raw files the cloud does
without are never stored; a pack whose checksum is wrong, or that reaches outside data/ and reference/, is refused."""
import importlib.util
import io
import json
import os
import tarfile
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location("hf_sync", Path(__file__).parent.parent / "tools" / "hf_sync.py")
hs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hs)


def _tree(root: Path):
    files = {"data/processed/sec_facts/320193.parquet": b"facts", "data/processed/prices/AAPL.parquet": b"prices",
             "data/processed/esef_manifest.csv": b"manifest", "data/raw/prices/AAPL.parquet": b"raw prices",
             "data/raw/edinet/lists/2025-06-24.json": b"{}", "data/raw/edinet/reports/E1/S1.csv": b"report",
             "data/raw/sec/quarterly/2025q1.zip": b"zip", "data/raw/sec/companyfacts.zip": b"big",
             "data/raw/dart/x.json": b"dart", "data/processed/update_backup/IN_PROGRESS": b"",
             "data/reference/universe.csv": b"u", "data/checks/issues.csv": b"i", "reference/value_fixes.csv": b"v",
             "data/finance.duckdb": b"db", "data/serving.duckdb": b"serving"}
    for i, (rel, data) in enumerate(files.items()):
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        ns = 1_700_000_000_123_456_789 + i * 1_000_003          # sub-second times tar alone would lose
        os.utime(p, ns=(ns, ns))
    return files


def _all(root: Path):
    return {f.relative_to(root).as_posix(): (f.read_bytes(), f.stat().st_mtime_ns)
            for f in root.rglob("*") if f.is_file()}


def test_push_then_pull_restores_files_and_exact_times(tmp_path):
    src, dst, store = tmp_path / "src", tmp_path / "dst", hs.DirStore(tmp_path / "store")
    _tree(src)
    names = hs.push(src, store)
    assert set(names) == set(hs.PACKS) | set(hs.PLAIN)
    dst.mkdir()
    hs.pull(dst, store)
    want = {k: v for k, v in _all(src).items() if not hs._excluded(k)}
    assert _all(dst) == want                                          # same bytes, same nanosecond times
    for gone in ("data/raw/edinet/reports/E1/S1.csv", "data/raw/sec/quarterly/2025q1.zip",
                 "data/raw/sec/companyfacts.zip", "data/processed/update_backup/IN_PROGRESS"):
        assert gone not in _all(dst)                                  # D106: never stored
    # each file in exactly one pack
    packed = [f for n in hs.PACKS for f in hs.pack_files(src, n)]
    assert len(packed) == len(set(packed))


def test_a_push_sends_only_what_changed(tmp_path):
    src, store = tmp_path / "src", hs.DirStore(tmp_path / "store")
    _tree(src)
    hs.push(src, store)
    assert hs.push(src, store) == []                                  # nothing changed: nothing sent
    (src / "data/processed/prices/AAPL.parquet").write_bytes(b"new prices")
    (src / "data/serving.duckdb").write_bytes(b"new serving")
    assert set(hs.push(src, store)) == {"processed_prices.tar", "serving.duckdb"}
    state = json.loads((tmp_path / "store" / "state.json").read_text())
    assert all(v.get("sha256") for v in state.values())               # every entry keeps its checksum


def test_the_app_pulls_its_database_alone(tmp_path):
    src, dst, store = tmp_path / "src", tmp_path / "dst", hs.DirStore(tmp_path / "store")
    _tree(src)
    hs.push(src, store)
    dst.mkdir()
    assert hs.pull(dst, store, only=["serving.duckdb"]) == {"serving.duckdb": 1}
    assert [p.relative_to(dst).as_posix() for p in dst.rglob("*") if p.is_file()] == ["data/serving.duckdb"]


def test_a_damaged_or_hostile_pack_is_refused(tmp_path):
    src, dst, store = tmp_path / "src", tmp_path / "dst", hs.DirStore(tmp_path / "store")
    _tree(src)
    hs.push(src, store)
    dst.mkdir()
    pack = tmp_path / "store" / "records.tar"
    pack.write_bytes(pack.read_bytes()[:-512] + b"x" * 512)          # changed after the push
    with pytest.raises(SystemExit, match="checksum"):
        hs.pull(dst, store)
    bad = tmp_path / "bad.tar"
    with tarfile.open(bad, "w") as t:
        for name, data in ((hs.MTIMES, b"{}"), ("../outside.txt", b"x")):
            info = tarfile.TarInfo(name)
            info.size = len(data)
            t.addfile(info, io.BytesIO(data))
    with pytest.raises(ValueError, match="unexpected member"):
        hs.unpack(bad, dst)
    assert not (tmp_path / "outside.txt").exists()


def test_failed_run_saves_checks_without_touching_the_state(tmp_path):
    root, store_dir = tmp_path / "repo", tmp_path / "store"
    _tree(root)
    store = hs.DirStore(store_dir)
    hs.push(root, store)
    state_before = (store_dir / hs.STATE).read_bytes()
    (root / "data/checks/financials_issues.csv").write_bytes(b"open warnings")
    name = hs.push_failed(root, store, "2026-12-09T0654Z-run8")
    assert name == "failed-runs/2026-12-09T0654Z-run8-checks.tar"
    assert (store_dir / hs.STATE).read_bytes() == state_before          # the data's state stays the last good one
    with tarfile.open(store_dir / name) as t:
        names = set(t.getnames()) - {hs.MTIMES}
    assert names == {"data/checks/issues.csv", "data/checks/financials_issues.csv"}
    back = tmp_path / "back"                                             # a later pull ignores it
    hs.pull(back, store)
    assert not (back / "failed-runs").exists()


def test_failed_run_without_checks_sends_nothing(tmp_path):
    store_dir = tmp_path / "store"
    assert hs.push_failed(tmp_path / "empty", hs.DirStore(store_dir), "x") is None
    assert not store_dir.exists()


# ---- review: reviewed warnings into the dataset's reference/reviewed_warnings.csv, nothing else touched

def _reviewed_store(tmp_path):
    root, store_dir = tmp_path / "repo", tmp_path / "store"
    _tree(root)
    (root / hs.REVIEWED).write_text("check,company_id,fiscal_year_end,metric,explanation,checked_value\n"
                                    "jump,A,2024-12-31,revenue,old review,10.0\n"
                                    "vs_yahoo,B,2024-12-31,revenue,kept,5.0\n", encoding="utf-8")
    store = hs.DirStore(store_dir)
    hs.push(root, store)
    return store, store_dir


def _review_file(tmp_path, rows):
    f = tmp_path / "reviews.csv"
    f.write_text("check,company_id,fiscal_year_end,metric,explanation,checked_value\n" + "".join(r + "\n" for r in rows),
                 encoding="utf-8")
    return f


def test_review_adds_rows_and_changes_only_the_records_pack(tmp_path):
    store, store_dir = _reviewed_store(tmp_path)
    before = json.loads((store_dir / hs.STATE).read_text())
    rows = hs.read_reviews(_review_file(tmp_path, ["vs_yahoo,C,2025-12-31,revenue,Yahoo's figure is wrong,309064000000.0",
                                                   "jump,A,2024-12-31,revenue,new review,11.0"]))
    assert hs.add_reviews(store, rows, "test") == (2, 1)            # one new, one replacing the earlier review of A
    after = json.loads((store_dir / hs.STATE).read_text())
    assert {n for n in after if after[n] != before[n]} == {hs.REVIEW_PACK}
    back = tmp_path / "back"
    hs.pull(back, store)
    text = (back / hs.REVIEWED).read_text(encoding="utf-8")
    assert "old review" not in text and "kept" in text and "new review,11.0" in text and "309064000000.0" in text
    assert (back / "reference/value_fixes.csv").read_bytes() == b"v"     # the rest of the pack as it was
    assert hs.local_state(back)[hs.REVIEW_PACK]["listing"] == after[hs.REVIEW_PACK]["listing"]   # next update: no change


def test_review_refuses_a_row_without_its_figure_or_explanation(tmp_path):
    for bad in ["vs_yahoo,C,2025-12-31,revenue,why,", "vs_yahoo,C,2025-12-31,revenue,,1.0", "vs_yahoo,C,2025-12-31,revenue,why,n/a"]:
        with pytest.raises(SystemExit):
            hs.read_reviews(_review_file(tmp_path, [bad]))


def test_review_is_refused_while_an_update_runs(tmp_path, monkeypatch):
    store, store_dir = _reviewed_store(tmp_path)
    before = (store_dir / hs.REVIEW_PACK).read_bytes()
    monkeypatch.setenv("HF_STORE", str(store_dir))
    monkeypatch.setattr(hs, "update_running", lambda repo=hs.GITHUB_REPO: True)
    f = _review_file(tmp_path, ["vs_yahoo,C,2025-12-31,revenue,why,1.0"])
    with pytest.raises(SystemExit, match="update is queued or running"):
        hs.main(["review", str(f)])
    assert (store_dir / hs.REVIEW_PACK).read_bytes() == before
