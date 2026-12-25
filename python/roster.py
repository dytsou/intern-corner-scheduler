import csv
import io
import re
from itertools import count
from typing import Any, Dict, List, Tuple

COLUMNS = {
    "name": "name",
    "姓名": "name",
    "host": "host",
    "桌長": "host",
    "same_once": "same_once",
    "同桌一次": "same_once",
    "never_together": "never_together",
    "不同桌": "never_together",
}
HOST_VALUES = {"1", "y", "yes", "true", "v", "x", "是"}
GUEST_VALUES = {"", "0", "n", "no", "false", "否"}


def _read_rows(text: str) -> List[List[str]]:
    delimiter = "\t" if "\t" in text else ","
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter, strict=True)
    try:
        rows = [[cell.strip() for cell in row] for row in reader]
    except csv.Error as exc:
        raise ValueError(f"Check the quotes in the roster, line {reader.line_num}: {exc}.") from exc
    return [row for row in rows if any(row)]


def _read_people(rows: List[List[str]]) -> List[Dict[str, str]]:
    columns = [COLUMNS.get(re.sub(r"[\s-]+", "_", cell.lower())) for cell in rows[0]]
    if "name" not in columns:
        for row in rows:
            if sum(map(bool, row)) > 1:
                raise ValueError(
                    f'The row "{", ".join(filter(None, row))}" has more than one cell. '
                    'Put one name per line, or add a header row with a "name" column.'
                )
        return [{"name": "".join(row)} for row in rows]

    for column in COLUMNS.values():
        if columns.count(column) > 1:
            raise ValueError(f'The header row has more than one "{column}" column.')
    people = []
    for row in rows[1:]:
        person = dict(zip(columns, row))
        if not person.get("name"):
            raise ValueError(f'The row "{", ".join(filter(None, row))}" has no name.')
        if any(row[len(columns):]):
            raise ValueError(
                f'"{person["name"]}" has more cells than the header row. '
                "Put quotes around a cell that contains a comma."
            )
        people.append(person)
    return people


def _is_host(person: Dict[str, str]) -> bool:
    value = person.get("host", "")
    if value.lower() in HOST_VALUES:
        return True
    if value.lower() in GUEST_VALUES:
        return False
    raise ValueError(
        f'"{person["name"]}" has an unknown host value "{value}". Use 1, or leave the cell empty.'
    )


def _read_pairs(
    people: List[Dict[str, str]], column: str, ids: Dict[str, int]
) -> List[Tuple[int, int]]:
    pairs = []
    for person in people:
        name = person["name"]
        for other in re.split("[;；、,]", person.get(column, "")):
            other = other.strip()
            if not other:
                continue
            if other == name:
                raise ValueError(f'"{name}" is in their own {column} cell.')
            if other not in ids:
                raise ValueError(f'"{name}" has "{other}" in {column}, who is not in the roster.')
            pairs.append((min(ids[name], ids[other]), max(ids[name], ids[other])))
    return list(dict.fromkeys(pairs))


def parse_roster(text: str) -> Dict[str, Any]:
    rows = _read_rows(text.removeprefix("\ufeff"))
    people = _read_people(rows) if rows else []
    if not people:
        raise ValueError("The roster is empty.")

    # The scheduler requires hosts to be participants 1..b.
    is_host = [_is_host(person) for person in people]
    hosts = sum(is_host)
    host_ids, guest_ids = count(1), count(hosts + 1)
    ids: Dict[str, int] = {}
    for person, host in zip(people, is_host):
        if person["name"] in ids:
            raise ValueError(f'"{person["name"]}" is in the roster more than once.')
        ids[person["name"]] = next(host_ids if host else guest_ids)

    return {
        "roster": [{"id": participant, "name": name} for name, participant in ids.items()],
        "hosts": hosts,
        "same_once_pairs": _read_pairs(people, "same_once", ids),
        "never_together_pairs": _read_pairs(people, "never_together", ids),
    }


def schedule_to_csv(schedule: Dict[str, Any]) -> str:
    people = schedule.get("roster") or [
        {"id": p, "name": f"P{p}"} for p in range(1, schedule["participants"] + 1)
    ]
    rounds = schedule["assignments"]
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["name", *(f"round_{r}" for r in range(1, len(rounds) + 1))])
    for person in people:
        seats = [
            next(t for t, table in enumerate(tables, 1) if person["id"] in table)
            for tables in rounds
        ]
        writer.writerow([person["name"], *seats])
    return out.getvalue()
