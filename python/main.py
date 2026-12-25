import argparse
import sys
import json
from pathlib import Path
from typing import Any, Dict, List, Tuple

from roster import parse_roster, schedule_to_csv
from scheduler import schedule


def parse_stdin() -> Tuple[int, int, int, List[Tuple[int, int]], List[Tuple[int, int]]]:
    data = sys.stdin.read().strip().split()
    if len(data) < 3:
        raise ValueError("Expected at least three integers: a b c")
    ptr = 0

    def next_int() -> int:
        nonlocal ptr
        if ptr >= len(data):
            raise ValueError("Unexpected end of input")
        try:
            val = int(data[ptr])
        except ValueError as e:
            raise ValueError(f"Invalid integer at position {ptr}: {data[ptr]}") from e
        ptr += 1
        return val

    a = next_int()
    b = next_int()
    c = next_int()

    d = next_int()
    same_pairs: List[Tuple[int, int]] = []
    for _ in range(d):
        u = next_int()
        v = next_int()
        same_pairs.append((u, v))

    x = next_int()
    never_pairs: List[Tuple[int, int]] = []
    for _ in range(x):
        y = next_int()
        z = next_int()
        never_pairs.append((y, z))

    return a, b, c, same_pairs, never_pairs


def _read_int(prompt: str, invalid_msg: str) -> int:
    sys.stderr.write(prompt)
    sys.stderr.flush()
    while True:
        line = sys.stdin.readline().strip()
        try:
            return int(line)
        except Exception:
            sys.stderr.write(invalid_msg)
            sys.stderr.flush()


def _read_three_ints(prompt: str, invalid_msg: str) -> Tuple[int, int, int]:
    sys.stderr.write(prompt)
    sys.stderr.flush()
    while True:
        parts = sys.stdin.readline().strip().split()
        if len(parts) == 3:
            try:
                a, b, c = map(int, parts)
                return a, b, c
            except Exception:
                pass
        sys.stderr.write(invalid_msg)
        sys.stderr.flush()


def _read_pair(prompt: str, invalid_msg: str) -> Tuple[int, int]:
    sys.stderr.write(prompt)
    sys.stderr.flush()
    while True:
        parts = sys.stdin.readline().strip().split()
        if len(parts) == 2:
            try:
                u, v = int(parts[0]), int(parts[1])
                return u, v
            except Exception:
                pass
        sys.stderr.write(invalid_msg)
        sys.stderr.flush()


def parse_interactive() -> Tuple[int, int, int, List[Tuple[int, int]], List[Tuple[int, int]]]:
    # Prompts go to stderr to avoid polluting JSON stdout
    a, b, c = _read_three_ints(
        "Enter 'a b c' (participants tables rounds):\n",
        "Invalid. Please enter three integers: a b c\n",
    )
    d = _read_int(
        "Enter d (number of 'same-once' pairs):\n",
        "Invalid. Enter an integer for d.\n",
    )
    same_pairs = [
        _read_pair(
            f"Enter {d} lines of 'e f' pairs for same-once:\n",
            "Invalid. Enter two integers: e f\n",
        )
        for _ in range(d)
    ]
    x = _read_int(
        "Enter x (number of 'never-together' pairs):\n",
        "Invalid. Enter an integer for x.\n",
    )
    never_pairs = [
        _read_pair(
            f"Enter {x} lines of 'y z' pairs for never-together:\n",
            "Invalid. Enter two integers: y z\n",
        )
        for _ in range(x)
    ]
    return a, b, c, same_pairs, never_pairs


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Seat participants at round tables. With no options, read numbers from stdin."
    )
    parser.add_argument("--roster", metavar="FILE", help="roster CSV file, or - for stdin")
    parser.add_argument("--rounds", metavar="N", type=int, help="number of rounds (required with --roster)")
    parser.add_argument("--tables", metavar="N", type=int, help="number of tables (default: hosts in the roster)")
    parser.add_argument("--output", metavar="FILE", help="write the schedule to this CSV file")
    args = parser.parse_args()
    if args.roster is None and (args.rounds is not None or args.tables is not None):
        parser.error("--rounds and --tables need --roster")
    if args.roster is not None and args.rounds is None:
        parser.error("--roster needs --rounds")
    return args


def _read_roster(args: argparse.Namespace) -> Tuple[int, Dict[str, Any]]:
    data = sys.stdin.buffer.read() if args.roster == "-" else Path(args.roster).read_bytes()
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValueError('The roster is not UTF-8. In Excel, save it as "CSV UTF-8".') from exc
    parsed = parse_roster(text)
    print(
        f"Roster: people {len(parsed['roster'])}, hosts {parsed['hosts']}, "
        f"same-once pairs {len(parsed['same_once_pairs'])}, "
        f"never-together pairs {len(parsed['never_together_pairs'])}",
        file=sys.stderr,
    )
    tables = parsed["hosts"] if args.tables is None else args.tables
    if args.tables is None and tables == 0:
        raise ValueError("No host is marked in the roster. Mark the hosts or pass --tables.")
    return tables, parsed


def _write_csv(path: str, result: Dict[str, Any]) -> None:
    status = result["solver_status"]
    if status not in ("OPTIMAL", "FEASIBLE"):
        sys.exit(f"No schedule found (solver status {status}). {path} was not written.")
    text = schedule_to_csv(result)
    try:
        # Excel needs the BOM to read Chinese names.
        Path(path).write_bytes(text.encode("utf-8-sig"))
    except OSError as exc:
        sys.exit(f"Could not write the schedule CSV: {exc}")


def main() -> None:
    args = _parse_args()
    try:
        roster = None
        if args.roster is not None:
            b, parsed = _read_roster(args)
            roster = parsed["roster"]
            a, c = len(roster), args.rounds
            same_pairs, never_pairs = parsed["same_once_pairs"], parsed["never_together_pairs"]
        # If running interactively, guide the user with prompts.
        elif sys.stdin.isatty():
            a, b, c, same_pairs, never_pairs = parse_interactive()
        else:
            a, b, c, same_pairs, never_pairs = parse_stdin()
        print("start scheduler")
        result = schedule(a, b, c, same_pairs, never_pairs)
        if roster:
            result["roster"] = roster
        print(json.dumps(result, separators=(",", ":")))
    except Exception as exc:
        print(json.dumps({
            "error": str(exc)
        }), file=sys.stdout)
        if args.roster is not None:
            # The JSON line escapes Chinese names, so repeat the error in plain text.
            print(exc, file=sys.stderr)
        sys.exit(1)
    if args.output is not None:
        _write_csv(args.output, result)


if __name__ == "__main__":
    main()
