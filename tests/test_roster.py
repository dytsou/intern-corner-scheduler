"""Tests for the roster module and the CLI options that use it"""
import json
import subprocess
import sys
from pathlib import Path

import pytest
from python.roster import parse_roster, schedule_to_csv

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "fixtures" / "roster.csv"


def run_cli(*args, stdin=b"", cwd=ROOT):
    return subprocess.run(
        [sys.executable, str(ROOT / "python" / "main.py"), *args],
        input=stdin, cwd=cwd, capture_output=True, timeout=90,
    )


class TestParseRoster:
    """Tests for parse_roster function"""

    def test_shared_fixture(self):
        """The same expectations are in tests/roster.test.js"""
        assert parse_roster(FIXTURE.read_text(encoding="utf-8")) == {
            "roster": [
                {"id": 3, "name": "王小明"},
                {"id": 1, "name": "林雅婷"},
                {"id": 4, "name": "陳美玲"},
                {"id": 2, "name": "Lee, Amy"},
                {"id": 5, "name": "張志豪"},
                {"id": 6, "name": "Bob"},
            ],
            "hosts": 2,
            "same_once_pairs": [(3, 4), (4, 5)],
            "never_together_pairs": [(2, 5)],
        }

    def test_plain_list(self):
        """A roster without a header is one name per line"""
        assert parse_roster("\ufeffAnn\r\n\r\n Bob \r\nCy\r\n") == {
            "roster": [{"id": 1, "name": "Ann"}, {"id": 2, "name": "Bob"}, {"id": 3, "name": "Cy"}],
            "hosts": 0,
            "same_once_pairs": [],
            "never_together_pairs": [],
        }

    def test_tab_paste_with_chinese_headers(self):
        """A paste from a spreadsheet, with every separator between names"""
        parsed = parse_roster(
            "不同桌\t桌長\t姓名\t同桌一次\n"
            "\t\t甲\t乙；丙、丁,戊;乙\n"
            "丙\t是\t乙\t\n"
            "\t否\t丙\n"
            "\t\t丁\n"
            "\tV\t戊\n"
        )
        assert [(p["id"], p["name"]) for p in parsed["roster"]] == [
            (3, "甲"), (1, "乙"), (4, "丙"), (5, "丁"), (2, "戊"),
        ]
        assert parsed["hosts"] == 2
        assert parsed["same_once_pairs"] == [(1, 3), (3, 4), (3, 5), (2, 3)]
        assert parsed["never_together_pairs"] == [(1, 4)]

    def test_quoted_cells(self):
        """Doubled quotes, and a line break inside a cell"""
        parsed = parse_roster('name,note\r\n"Ann ""A"" Lin","two\r\nlines"\r\nBob "B" Wu,\r\n')
        assert [p["name"] for p in parsed["roster"]] == ['Ann "A" Lin', 'Bob "B" Wu']

    @pytest.mark.parametrize("text, expected", [
        ("", "empty"),
        ("name,host\n,\n", "empty"),
        ("Ann,Bob\n", "Ann, Bob"),
        ("Ann,Bob\n", '"name" column'),
        ("name,host\nAnn,1\n,yes\n", "yes"),
        ("name\nAnn\nBob\nAnn\n", "Ann"),
        ("name,host\nAnn,maybe\n", "maybe"),
        ("name,same_once\nAnn,Zed\n", "Zed"),
        ("name,never_together\nAnn,Ann\n", "Ann"),
        ("name,姓名\nAnn,Bob\n", '"name" column'),
        ("name,same_once\nAnn,Bob,Cy\nBob\nCy\n", "Ann"),
        ('name\n"Ann\nBob\n', "quotes"),
        ('name\n"Ann"x\n', "quotes"),
    ])
    def test_errors_name_the_problem(self, text, expected):
        """Every rejected roster says which person or value is wrong"""
        with pytest.raises(ValueError) as error:
            parse_roster(text)
        assert expected in str(error.value)


class TestScheduleToCsv:
    """Tests for schedule_to_csv function"""

    ASSIGNMENTS = [[[1, 3], [2, 4]], [[1, 4], [2, 3]]]

    def test_follows_roster_order_and_quotes_when_needed(self):
        """Rows follow the roster, not the IDs"""
        roster = [
            {"id": 3, "name": "王小明"}, {"id": 1, "name": "Lee, Amy"},
            {"id": 4, "name": 'Bob "B" Wu'}, {"id": 2, "name": "Cy"},
        ]
        assert schedule_to_csv(
            {"participants": 4, "assignments": self.ASSIGNMENTS, "roster": roster}
        ) == (
            "name,round_1,round_2\r\n"
            "王小明,1,2\r\n"
            '"Lee, Amy",1,1\r\n'
            '"Bob ""B"" Wu",2,1\r\n'
            "Cy,2,2\r\n"
        )

    def test_without_roster(self):
        """Rows are participant numbers when there are no names"""
        assert schedule_to_csv({"participants": 4, "assignments": self.ASSIGNMENTS}) == (
            "name,round_1,round_2\r\nP1,1,1\r\nP2,2,2\r\nP3,1,2\r\nP4,2,1\r\n"
        )


class TestCli:
    """Tests for the command line, run as a subprocess"""

    def test_no_flags_output_is_unchanged(self):
        """Without options, stdin in and stdout out stay the same"""
        result = run_cli(stdin=b"2 2 1 0 0")
        assert result.returncode == 0
        assert result.stdout.decode().splitlines() == [
            "start scheduler",
            '{"participants":2,"tables":2,"rounds":1,"table_sizes":[1,1],'
            '"table_sizes_per_round":[[1,1]],"assignments":[[[1],[2]]],'
            '"satisfied_same_once_pairs":[],"unsatisfied_same_once_pairs":[],'
            '"never_together_violations":[],"objective_value":0,"solver_status":"OPTIMAL"}',
        ]
        assert result.stderr == b""

    def test_roster_to_csv(self, tmp_path):
        """The CSV has the table numbers of the JSON result, in roster order"""
        (tmp_path / "roster.csv").write_bytes(b"\xef\xbb\xbf" + FIXTURE.read_bytes())
        result = run_cli(
            "--roster", "roster.csv", "--rounds", "3", "--output", "schedule.csv", cwd=tmp_path
        )
        assert result.returncode == 0
        assert result.stderr.decode().splitlines() == [
            "Roster: people 6, hosts 2, same-once pairs 2, never-together pairs 1"
        ]

        schedule = json.loads(result.stdout.decode().splitlines()[-1])
        assert schedule["never_together_violations"] == []
        ids = {"王小明": 3, "林雅婷": 1, "陳美玲": 4, '"Lee, Amy"': 2, "張志豪": 5, "Bob": 6}
        expected = "\ufeffname,round_1,round_2,round_3\r\n"
        for name, participant in ids.items():
            tables = [
                str([participant in table for table in tables].index(True) + 1)
                for tables in schedule["assignments"]
            ]
            expected += ",".join([name, *tables]) + "\r\n"
        assert (tmp_path / "schedule.csv").read_bytes().decode("utf-8") == expected

    def test_roster_from_stdin_with_tables(self):
        """A plain list has no hosts, so --tables sets the table count"""
        result = run_cli(
            "--roster", "-", "--rounds", "1", "--tables", "2", stdin="甲\n乙\n丙\n".encode()
        )
        assert result.returncode == 0
        assert json.loads(result.stdout.decode().splitlines()[-1])["tables"] == 2

    def test_output_without_roster(self, tmp_path):
        """--output also works with the numbers on stdin"""
        output = tmp_path / "schedule.csv"
        assert run_cli("--output", str(output), stdin=b"2 2 1 0 0", cwd=tmp_path).returncode == 0
        assert output.read_bytes() == b"\xef\xbb\xbfname,round_1\r\nP1,1\r\nP2,2\r\n"

    def test_infeasible_leaves_the_output_file_untouched(self, tmp_path):
        """No CSV is written when the solver finds no schedule"""
        output = tmp_path / "schedule.csv"
        output.write_bytes(b"keep me")
        result = run_cli(
            "--roster", "-", "--rounds", "1", "--output", str(output),
            stdin=b"name,host,never_together\nAnn,1,\nBob,,Cy\nCy,,\n",
            cwd=tmp_path,
        )
        assert result.returncode == 1
        assert json.loads(result.stdout.decode().splitlines()[-1])["solver_status"] == "INFEASIBLE"
        assert "No schedule can keep every rule" in result.stderr.decode()
        assert output.read_bytes() == b"keep me"

    @pytest.mark.parametrize("args", [
        ["--roster", "../roster.csv", "--rounds", "1"],
        ["--output", "../schedule.csv"],
        ["--output", "link/schedule.csv"],
    ])
    def test_files_outside_the_home_and_current_folder(self, monkeypatch, tmp_path, args):
        """A path cannot lead out through .. or a link, and nothing is solved or written"""
        home, work = tmp_path / "home", tmp_path / "work"
        home.mkdir()
        work.mkdir()
        (work / "link").symlink_to(tmp_path)
        (tmp_path / "roster.csv").write_text("name,host\nAnn,1\nBob,\n")
        monkeypatch.setenv("HOME", str(home))
        result = run_cli(*args, stdin=b"2 2 1 0 0", cwd=work)
        assert result.returncode == 1
        assert "outside your home folder" in result.stderr.decode()
        assert b"start scheduler" not in result.stdout
        assert not (tmp_path / "schedule.csv").exists()
        assert run_cli("--output", str(home / "a.csv"), stdin=b"2 2 1 0 0", cwd=work).returncode == 0

    @pytest.mark.parametrize("args, stdin, expected", [
        (["--rounds", "1"], "甲\n乙\n", "--tables"),
        (["--rounds", "1", "--tables", "3"], "甲\n乙\n", "tables"),
        (["--rounds", "0", "--tables", "1"], "甲\n乙\n", "rounds"),
        (["--rounds", "1"], "name\n甲\n甲\n", "甲"),
        (["--rounds", "1"], "name,host\n王,1\n".encode("big5"), "CSV UTF-8"),
        ([], "甲\n", "--rounds"),
    ])
    def test_errors_reach_stderr(self, args, stdin, expected):
        """A bad roster or option exits non-zero and says why"""
        data = stdin if isinstance(stdin, bytes) else stdin.encode()
        result = run_cli("--roster", "-", *args, stdin=data)
        assert result.returncode != 0
        assert expected in result.stderr.decode()
