"""Tests for the trade-offs offered when no schedule keeps every rule"""
import importlib
import io
import json
import os
import subprocess
import sys
from itertools import combinations

import pytest
from python.scheduler import TRADEOFFS, describe_failure, describe_tradeoff, schedule
from test_roster import ROOT, run_cli

# 6 people, 2 tables, 3 rounds, same-once 3-5, never-together 4-6
README_INPUT = b"6 2 3\n1\n3 5\n1\n4 6\n"


def count_meetings(result, u, v):
    return sum(
        u in table and v in table for tables in result["assignments"] for table in tables
    )


def check_seating(result, participants, tables, rounds):
    """Everyone sits once per round, hosts at their own table, sizes differ by at most one"""
    assert len(result["assignments"]) == result["rounds"] == rounds
    for seating in result["assignments"]:
        assert sorted(sum(seating, [])) == list(range(1, participants + 1))
        assert all(host in seating[host - 1] for host in range(1, tables + 1))
        assert max(map(len, seating)) - min(map(len, seating)) <= 1


def last_json(result):
    return json.loads(result.stdout.decode().splitlines()[-1])


class TestTradeoffs:
    """Tests for schedule() with a trade-off"""

    def test_repeat_keeps_never_together_rules(self):
        """Two guest pairs meet once more, and 4 never sits with 6"""
        result = schedule(6, 2, 3, [(3, 5)], [(4, 6)], tradeoff="repeat")
        check_seating(result, 6, 2, 3)
        assert result["tradeoff"] == "repeat"
        assert count_meetings(result, 4, 6) == 0
        assert result["never_together_violations"] == []
        repeated = [
            [u, v] for u, v in combinations(range(3, 7), 2) if count_meetings(result, u, v) > 1
        ]
        assert result["repeated_pairs"] == repeated
        assert sum(count_meetings(result, u, v) - 1 for u, v in repeated) == 2
        assert describe_tradeoff(result).startswith("2 extra meetings (")

    def test_never_together_keeps_guests_apart_after_one_meeting(self):
        """One rule is dropped, no guest pair meets twice, and 3 meets 5"""
        result = schedule(6, 2, 3, [(3, 5)], [(4, 6)], tradeoff="never_together")
        check_seating(result, 6, 2, 3)
        assert result["tradeoff"] == "never_together"
        assert result["never_together_violations"] == [[4, 6]]
        assert count_meetings(result, 4, 6) == 1
        assert result["repeated_pairs"] == []
        assert all(count_meetings(result, u, v) <= 1 for u, v in combinations(range(3, 7), 2))
        assert count_meetings(result, 3, 5) == 1
        assert result["satisfied_same_once_pairs"] == [[3, 5]]
        assert result["objective_value"] == 1000 + 5 * 2 + 7
        assert describe_tradeoff(result).startswith("1 never-together rule dropped (4 × 6), 1 meeting")

    def test_repeated_same_once_pair_is_not_rewarded(self):
        """When some pair has to meet twice, it is not the same-once pair"""
        result = schedule(6, 2, 3, [(3, 4)], [(4, 6)], tradeoff="repeat")
        assert count_meetings(result, 3, 4) == 1
        assert result["satisfied_same_once_pairs"] == [[3, 4]]
        assert result["repeated_pairs"] == [[3, 6], [4, 5]]

    def test_only_one_of_two_host_rules_is_dropped(self):
        """Guest 3 may sit with no host, so one rule must go and the other stays"""
        rules = [(1, 3), (2, 3)]
        assert schedule(6, 2, 2, [], rules, tradeoff="repeat")["solver_status"] == "INFEASIBLE"
        result = schedule(6, 2, 2, [], rules, tradeoff="never_together")
        check_seating(result, 6, 2, 2)
        assert sorted(count_meetings(result, u, v) for u, v in rules) == [0, 2]
        assert len(result["never_together_violations"]) == 1

    @pytest.mark.parametrize("kind", TRADEOFFS)
    def test_no_kind_helps(self, kind):
        """4 rounds need repeats, and guest 3 has no table without a dropped rule"""
        result = schedule(6, 2, 4, [], [(1, 3), (2, 3)], tradeoff=kind)
        assert result["solver_status"] == "INFEASIBLE"

    def test_long_pair_lists_are_shortened(self):
        """The text shows three pairs with names, and counts the rest"""
        text = describe_tradeoff({
            "tradeoff": "repeat",
            "roster": [{"id": n, "name": name} for n, name in enumerate("甲乙丙丁戊", 1)],
            "assignments": [[[1, 2, 3, 4, 5]], [[1, 2, 3, 4, 5]], [[1, 2]]],
            "repeated_pairs": [list(pair) for pair in combinations(range(1, 6), 2)],
            "satisfied_same_once_pairs": [],
            "unsatisfied_same_once_pairs": [],
            "solver_status": "FEASIBLE",
        })
        assert text.startswith("11 extra meetings (甲 × 乙, 甲 × 丙, 甲 × 丁, 7 more).")

    def test_time_limit_is_not_called_impossible(self):
        """UNKNOWN says that a schedule may exist, INFEASIBLE says that none does"""
        unknown = describe_failure("UNKNOWN", 45)
        assert "within 45 seconds" in unknown
        assert "longer time limit may find one" in unknown
        assert "No schedule can" not in unknown
        assert "No schedule can keep every rule" in describe_failure("INFEASIBLE", 45)


class TestCliTradeoffs:
    """Tests for the trade-off flow, run as a subprocess"""

    def test_flag_uses_the_tradeoff(self, tmp_path):
        """The cost goes to stderr, the schedule to stdout and the CSV"""
        output = tmp_path / "schedule.csv"
        result = run_cli(
            "--tradeoff", "never_together", "--output", str(output), stdin=README_INPUT, cwd=tmp_path
        )
        assert result.returncode == 0
        assert "No schedule can keep every rule" in result.stderr.decode()
        assert "1 never-together rule dropped (4 × 6)" in result.stderr.decode()
        chosen = last_json(result)
        assert chosen["tradeoff"] == "never_together"
        assert chosen["never_together_violations"] == [[4, 6]]
        assert output.read_text(encoding="utf-8-sig").startswith("name,round_1,round_2,round_3\nP1,1,1,1\n")

    def test_flag_is_not_used_when_every_rule_can_be_kept(self):
        """A schedule that keeps every rule wins over the trade-off"""
        result = run_cli("--tradeoff", "repeat", stdin=b"6 2 2 0 0")
        assert result.returncode == 0
        assert "tradeoff" not in last_json(result)
        assert result.stderr == b""

    def test_flag_that_cannot_help(self, tmp_path):
        """Exit 1 and no file when the kind gives no schedule"""
        output = tmp_path / "schedule.csv"
        result = run_cli(
            "--tradeoff", "repeat", "--output", str(output), stdin=b"6 2 2 0 2 1 3 2 3", cwd=tmp_path
        )
        assert result.returncode == 1
        assert "no schedule found" in result.stderr.decode()
        assert not output.exists()

    def test_listing_without_a_terminal(self, tmp_path):
        """Both options are listed with names, and nothing is chosen"""
        output = tmp_path / "schedule.csv"
        output.write_bytes(b"keep me")
        roster = "name,host,same_once,never_together\n甲,1\n乙,1\n丙,,戊\n丁,,,己\n戊\n己\n"
        result = run_cli(
            "--roster", "-", "--rounds", "3", "--output", str(output), stdin=roster.encode(), cwd=tmp_path
        )
        assert result.returncode == 1
        messages = result.stderr.decode()
        assert "1. Let people meet more than once (--tradeoff repeat): 2 extra meetings" in messages
        assert "2. Drop never-together rules (--tradeoff never_together): " in messages
        assert "(丁 × 己)" in messages
        assert last_json(result)["solver_status"] == "INFEASIBLE"
        assert output.read_bytes() == b"keep me"

    def test_no_kind_helps(self):
        """The message says what to change"""
        result = run_cli("--roster", "-", "--rounds", "4", stdin=(
            b"name,host,never_together\nA,1\nB,1\nC,,A;B\nD\nE\nF\n"
        ))
        assert result.returncode == 1
        assert "Try fewer rounds, more tables" in result.stderr.decode()

    @pytest.mark.parametrize("flags, kind", [
        ([], "repeat"),
        (["--tradeoff", "repeat"], "repeat"),
        (["--tradeoff", "never_together"], "never_together"),
    ])
    def test_relaxed_schedule_that_breaks_no_rule(self, monkeypatch, capsys, tmp_path, flags, kind):
        """After a time limit, a trade-off that costs nothing is the normal answer"""
        monkeypatch.syspath_prepend(ROOT / "python")
        cli = importlib.import_module("main")
        real_schedule = cli.schedule
        kinds = []

        def time_out_first(*args, tradeoff=None):
            kinds.append(tradeoff)
            if tradeoff is None:
                return {"solver_status": "UNKNOWN"}
            return real_schedule(*args, tradeoff=tradeoff)

        output = tmp_path / "schedule.csv"
        monkeypatch.chdir(tmp_path)
        monkeypatch.setattr(cli, "schedule", time_out_first)
        monkeypatch.setattr(sys, "argv", ["main.py", "--output", str(output), *flags])
        monkeypatch.setattr(sys, "stdin", io.StringIO("6 2 3\n1\n3 5\n1\n1 4\n"))
        cli.main()

        assert kinds == [None, kind]
        printed = capsys.readouterr()
        assert printed.err.splitlines() == [
            describe_failure("UNKNOWN", 60),
            "A schedule that keeps every rule was found after all.",
        ]
        result = json.loads(printed.out.splitlines()[-1])
        assert result.keys() == schedule(6, 2, 3, [(3, 5)], [(1, 4)]).keys()
        check_seating(result, 6, 2, 3)
        assert count_meetings(result, 1, 4) == 0
        assert all(count_meetings(result, u, v) == 1 for u, v in combinations(range(3, 7), 2))
        assert output.read_text(encoding="utf-8-sig").startswith("name,round_1,round_2,round_3\nP1,1,1,1\n")

    @pytest.mark.skipif(sys.platform == "win32", reason="needs a pseudo-terminal")
    @pytest.mark.parametrize("answer, chosen", [
        (b"7\n2\n", "never_together"),
        (b"\n", None),
        (b"\x04", None),
    ])
    def test_terminal_prompt(self, tmp_path, answer, chosen):
        """A number picks an option. Enter or end of input stops."""
        roster = tmp_path / "roster.csv"
        roster.write_text(
            "name,host,same_once,never_together\nA,1\nB,1\nC,,E\nD,,,F\nE\nF\n", encoding="utf-8"
        )
        output = tmp_path / "schedule.csv"
        output.write_bytes(b"keep me")
        terminal, stdin = os.openpty()
        os.write(terminal, answer)
        result = subprocess.run(
            [sys.executable, str(ROOT / "python" / "main.py"), "--roster", str(roster),
             "--rounds", "3", "--output", str(output)],
            stdin=stdin, cwd=tmp_path, capture_output=True, timeout=90,
        )
        os.close(stdin)
        os.close(terminal)
        assert "Enter a number" in result.stderr.decode()
        assert last_json(result).get("tradeoff") == chosen
        assert result.returncode == (0 if chosen else 1)
        assert (output.read_bytes() == b"keep me") == (chosen is None)
