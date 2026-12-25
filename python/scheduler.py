from collections import Counter
from itertools import combinations
from typing import Callable, List, NamedTuple, Optional, Tuple, Dict, Any

from ortools.sat.python import cp_model

DEFAULT_TIME_LIMIT_SECONDS = 60


class Slack(NamedTuple):
    """Variables that let one kind of rule bend. Empty when every rule is hard."""
    extra_meetings: Dict[Tuple[int, int], Any] = {}
    clashes: Dict[Tuple[int, int, int], Any] = {}
    # Subtracted once each from the same-once part of the objective.
    unsatisfied: List[Any] = []
    # Minimized before the objective, the first list first.
    costs: List[List[Any]] = []


def compute_table_sizes(num_participants: int, num_tables: int) -> List[int]:
    base = num_participants // num_tables
    rem = num_participants % num_tables
    return [base + 1 if t < rem else base for t in range(num_tables)]


def _normalize_pairs(
    pairs: List[Tuple[int, int]], num_participants: int
) -> List[Tuple[int, int]]:
    seen = set()
    out: List[Tuple[int, int]] = []
    for u, v in pairs:
        if u == v:
            continue
        if not (1 <= u <= num_participants and 1 <= v <= num_participants):
            continue
        a, b = (u, v) if u < v else (v, u)
        key = (a, b)
        if key in seen:
            continue
        seen.add(key)
        out.append(key)
    return out


def _build_decision_vars(model, num_participants, num_tables, num_rounds):
    x = {}
    for p in range(1, num_participants + 1):
        for t in range(1, num_tables + 1):
            for r in range(num_rounds):
                x[(p, t, r)] = model.NewBoolVar(f"x_p{p}_t{t}_r{r}")
    return x


def _add_one_table_per_round(model, x, num_participants, num_tables, num_rounds):
    for p in range(1, num_participants + 1):
        for r in range(num_rounds):
            model.Add(sum(x[(p, t, r)] for t in range(1, num_tables + 1)) == 1)


def _add_table_balance(model, x, num_participants, num_tables, num_rounds):
    size = {}
    min_size = {}
    max_size = {}
    for r in range(num_rounds):
        min_size[r] = model.NewIntVar(0, num_participants, f"min_size_r{r}")
        max_size[r] = model.NewIntVar(0, num_participants, f"max_size_r{r}")
        for t in range(1, num_tables + 1):
            cnt = model.NewIntVar(0, num_participants, f"size_t{t}_r{r}")
            size[(t, r)] = cnt
            model.Add(cnt == sum(x[(p, t, r)] for p in range(1, num_participants + 1)))
            model.Add(cnt >= min_size[r])
            model.Add(cnt <= max_size[r])
        model.Add(max_size[r] - min_size[r] <= 1)
    return size


def _add_host_fixed(model, x, num_tables, num_rounds):
    for h in range(1, num_tables + 1):
        for r in range(num_rounds):
            for t in range(1, num_tables + 1):
                if t == h:
                    model.Add(x[(h, t, r)] == 1)
                else:
                    model.Add(x[(h, t, r)] == 0)


def _add_never_together(model, x, never_together_pairs, num_tables, num_rounds, clashes):
    for (u, v) in never_together_pairs:
        for r in range(num_rounds):
            for t in range(1, num_tables + 1):
                model.Add(x[(u, t, r)] + x[(v, t, r)] <= 1 + clashes.get((u, v, r), 0))


def _add_same_once(model, x, same_once_pairs, num_tables, num_rounds, extra_meetings):
    z = {}
    meet = {}
    meet_host = {}
    for i, (u, v) in enumerate(same_once_pairs):
        for r in range(num_rounds):
            meet_var = model.NewBoolVar(f"meet_i{i}_r{r}")
            meet[(i, r)] = meet_var
            z_vars = []
            for t in range(1, num_tables + 1):
                z_var = model.NewBoolVar(f"z_i{i}_t{t}_r{r}")
                z[(i, t, r)] = z_var
                model.Add(z_var <= x[(u, t, r)])
                model.Add(z_var <= x[(v, t, r)])
                model.Add(z_var >= x[(u, t, r)] + x[(v, t, r)] - 1)
                z_vars.append(z_var)
            model.AddMaxEquality(meet_var, z_vars)
        for h in range(1, num_tables + 1):
            mh = model.NewBoolVar(f"meet_host_i{i}_h{h}")
            meet_host[(i, h)] = mh
            model.AddMaxEquality(mh, [z[(i, h, r)] for r in range(num_rounds)])
        model.Add(sum(meet[(i, r)] for r in range(num_rounds)) <= 1 + extra_meetings.get((u, v), 0))
    return z, meet, meet_host


def _add_global_pairwise_unique(model, x, num_participants, num_tables, num_rounds, extra_meetings):
    for u in range(num_tables + 1, num_participants + 1):
        for v in range(u + 1, num_participants + 1):
            meet_uv_round = []
            for r in range(num_rounds):
                z_vars = []
                for t in range(1, num_tables + 1):
                    z_var = model.NewBoolVar(f"pair_u{u}_v{v}_t{t}_r{r}")
                    model.Add(z_var <= x[(u, t, r)])
                    model.Add(z_var <= x[(v, t, r)])
                    model.Add(z_var >= x[(u, t, r)] + x[(v, t, r)] - 1)
                    z_vars.append(z_var)
                meet_r = model.NewBoolVar(f"meet_u{u}_v{v}_r{r}")
                model.AddMaxEquality(meet_r, z_vars)
                meet_uv_round.append(meet_r)
            model.Add(sum(meet_uv_round) <= 1 + extra_meetings.get((u, v), 0))


def _add_host_diversity_vars(model, x, num_participants, num_tables, num_rounds, same_once_pairs, meet_host):
    visited_any = {}
    for p in range(num_tables + 1, num_participants + 1):
        for h in range(1, num_tables + 1):
            vph = model.NewBoolVar(f"visited_p{p}_h{h}")
            visited_any[(p, h)] = vph
            model.AddMaxEquality(vph, [x[(p, h, r)] for r in range(num_rounds)])

    pairs_by_participant: Dict[int, List[int]] = {p: [] for p in range(1, num_participants + 1)}
    for i, (u, v) in enumerate(same_once_pairs):
        pairs_by_participant[u].append(i)
        pairs_by_participant[v].append(i)

    distinct_pair_host = {}
    for p in range(1, num_participants + 1):
        idxs = pairs_by_participant[p]
        if not idxs:
            continue
        for h in range(1, num_tables + 1):
            var_list = [meet_host[(i, h)] for i in idxs if (i, h) in meet_host]
            if not var_list:
                continue
            y = model.NewBoolVar(f"pair_host_used_p{p}_h{h}")
            distinct_pair_host[(p, h)] = y
            model.AddMaxEquality(y, var_list)
    return visited_any, distinct_pair_host


def _relax_repeat(model, num_participants, num_tables, num_rounds, same_once_pairs, never_together_pairs):
    guest_pairs = combinations(range(num_tables + 1, num_participants + 1), 2)
    extra = {
        pair: model.NewIntVar(0, num_rounds - 1, f"extra_{pair}")
        for pair in dict.fromkeys([*same_once_pairs, *guest_pairs])
    }
    unsatisfied = []
    for pair in same_once_pairs:
        # A same-once pair that meets again counts as 0 meetings, not as 1.
        again = model.NewBoolVar(f"again_{pair}")
        model.Add(extra[pair] <= num_rounds * again)
        unsatisfied += [extra[pair], again]
    return Slack(extra_meetings=extra, unsatisfied=unsatisfied, costs=[list(extra.values())])


def _relax_never_together(model, num_participants, num_tables, num_rounds, same_once_pairs, never_together_pairs):
    dropped = []
    clashes = {}
    for u, v in never_together_pairs:
        drop = model.NewBoolVar(f"drop_{u}_{v}")
        dropped.append(drop)
        for r in range(num_rounds):
            clashes[(u, v, r)] = model.NewBoolVar(f"clash_{u}_{v}_r{r}")
            model.Add(clashes[(u, v, r)] <= drop)
    return Slack(clashes=clashes, costs=[dropped, list(clashes.values())])


def _plural(count: int, noun: str) -> str:
    return f"{count} {noun}{'' if count == 1 else 's'}"


def _list_pairs(result: Dict[str, Any], pairs: List[List[int]]) -> str:
    names = {person["id"]: person["name"] for person in result.get("roster", [])}
    shown = [f"{names.get(u, u)} × {names.get(v, v)}" for u, v in pairs[:3]]
    if len(pairs) > 3:
        shown.append(f"{len(pairs) - 3} more")
    return ", ".join(shown)


def _count_meetings(assignments: List[List[List[int]]]) -> Counter:
    return Counter(pair for tables in assignments for table in tables for pair in combinations(table, 2))


def _repeat_cost(result: Dict[str, Any]) -> str:
    meetings = _count_meetings(result["assignments"])
    pairs = result["repeated_pairs"]
    extra = sum(meetings[(u, v)] - 1 for u, v in pairs)
    return f"{_plural(extra, 'extra meeting')} ({_list_pairs(result, pairs)})."


def _never_together_cost(result: Dict[str, Any]) -> str:
    meetings = _count_meetings(result["assignments"])
    pairs = result["never_together_violations"]
    rounds = sum(meetings[(u, v)] for u, v in pairs)
    return (
        f"{_plural(len(pairs), 'never-together rule')} dropped ({_list_pairs(result, pairs)}), "
        f"{_plural(rounds, 'meeting')} in total."
    )


class Tradeoff(NamedTuple):
    label: str
    keeps: str
    relax: Callable[..., Slack]
    describe_cost: Callable[[Dict[str, Any]], str]


TRADEOFFS = {
    "repeat": Tradeoff(
        "Let people meet more than once",
        "Every never-together rule is kept.",
        _relax_repeat,
        _repeat_cost,
    ),
    "never_together": Tradeoff(
        "Drop never-together rules",
        "No two guests meet more than once.",
        _relax_never_together,
        _never_together_cost,
    ),
}


NO_TRADEOFF = (
    "Changing a single kind of rule was not enough to find a schedule. "
    "Try fewer rounds, more tables, or fewer never-together pairs."
)


def is_solved(result: Dict[str, Any]) -> bool:
    return result["solver_status"] in ("OPTIMAL", "FEASIBLE")


def describe_tradeoff(result: Dict[str, Any]) -> str:
    tradeoff = TRADEOFFS[result["tradeoff"]]
    parts = [tradeoff.describe_cost(result), tradeoff.keeps]
    satisfied = len(result["satisfied_same_once_pairs"])
    total = satisfied + len(result["unsatisfied_same_once_pairs"])
    if total:
        parts.append(f"Same-once pairs satisfied: {satisfied} of {total}.")
    if result["solver_status"] == "FEASIBLE":
        parts.append("This may not be the lowest cost.")
    return " ".join(parts)


def describe_failure(solver_status: str, time_limit_seconds: int) -> str:
    if solver_status == "INFEASIBLE":
        return "No schedule can keep every rule."
    return (
        f"No schedule that keeps every rule was found within {_plural(time_limit_seconds, 'second')}. "
        "A longer time limit may find one."
    )


def _rotation_table(participant: int, r: int, num_tables: int) -> int:
    """Guests in rows of num_tables: each row shifts by its row number, then one round seats rows together."""
    if participant <= num_tables:
        return participant
    row, column = divmod(participant - num_tables - 1, num_tables)
    turn = r % (num_tables + 1)
    return (row if turn == num_tables else column + turn * row) % num_tables + 1


def _hint_seats(model, x, num_participants, num_tables, num_rounds, never_together_pairs, max_seconds) -> float:
    """Hint the seating closest to the rotation that keeps the given rules. Returns the seconds used."""
    seat_model = cp_model.CpModel()
    seats = _build_decision_vars(seat_model, num_participants, num_tables, num_rounds)
    _add_one_table_per_round(seat_model, seats, num_participants, num_tables, num_rounds)
    _add_table_balance(seat_model, seats, num_participants, num_tables, num_rounds)
    _add_host_fixed(seat_model, seats, num_tables, num_rounds)
    _add_never_together(seat_model, seats, never_together_pairs, num_tables, num_rounds, {})
    seat_model.Maximize(sum(
        seats[(p, _rotation_table(p, r, num_tables), r)]
        for p in range(1, num_participants + 1)
        for r in range(num_rounds)
    ))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max_seconds
    solver.parameters.num_search_workers = 8
    if solver.Solve(seat_model) in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for key, var in x.items():
            model.AddHint(var, solver.Value(seats[key]))
    return solver.WallTime()


def _extract_assignments(solver, x, num_participants, num_tables, num_rounds):
    assignments = []
    for r in range(num_rounds):
        round_tables: List[List[int]] = [[] for _ in range(num_tables)]
        for t in range(1, num_tables + 1):
            for p in range(1, num_participants + 1):
                if solver.Value(x[(p, t, r)]) == 1:
                    round_tables[t - 1].append(p)
            round_tables[t - 1].sort()
        assignments.append(round_tables)
    return assignments


def _compute_same_once_stats(solver, meet, same_once_pairs, num_rounds):
    satisfied: List[List[int]] = []
    unsatisfied: List[List[int]] = []
    for i, (u, v) in enumerate(same_once_pairs):
        count = 0
        for r in range(num_rounds):
            if solver.Value(meet[(i, r)]) == 1:
                count += 1
        if count == 1:
            satisfied.append([u, v])
        else:
            unsatisfied.append([u, v])
    return satisfied, unsatisfied


def _pair_violates(solver, x, u, v, num_tables, num_rounds) -> bool:
    for r in range(num_rounds):
        for t in range(1, num_tables + 1):
            if solver.Value(x[(u, t, r)]) == 1 and solver.Value(x[(v, t, r)]) == 1:
                return True
    return False


def _compute_never_violations(solver, x, never_together_pairs, num_tables, num_rounds):
    violations: List[List[int]] = []
    for (u, v) in never_together_pairs:
        if _pair_violates(solver, x, u, v, num_tables, num_rounds):
            violations.append([u, v])
    return violations


def schedule(
    num_participants: int,
    num_tables: int,
    num_rounds: int,
    same_once_pairs: List[Tuple[int, int]],
    never_together_pairs: List[Tuple[int, int]],
    time_limit_seconds: int = DEFAULT_TIME_LIMIT_SECONDS,
    tradeoff: Optional[str] = None,
) -> Dict[str, Any]:
    # Indices: participants 1..a; tables 1..b; rounds 0..c-1
    assert num_participants >= num_tables > 0, (
        f"tables must be between 1 and the participant count ({num_participants}), got {num_tables}"
    )
    assert num_rounds > 0, f"rounds must be at least 1, got {num_rounds}"

    same_once_pairs = _normalize_pairs(same_once_pairs, num_participants)
    never_together_pairs = _normalize_pairs(never_together_pairs, num_participants)

    table_sizes = compute_table_sizes(num_participants, num_tables)

    model = cp_model.CpModel()
    x = _build_decision_vars(model, num_participants, num_tables, num_rounds)
    slack = Slack() if tradeoff is None else TRADEOFFS[tradeoff].relax(
        model, num_participants, num_tables, num_rounds, same_once_pairs, never_together_pairs
    )
    _add_one_table_per_round(model, x, num_participants, num_tables, num_rounds)
    _add_table_balance(model, x, num_participants, num_tables, num_rounds)
    _add_host_fixed(model, x, num_tables, num_rounds)
    _add_never_together(model, x, never_together_pairs, num_tables, num_rounds, slack.clashes)
    _, meet, meet_host = _add_same_once(
        model, x, same_once_pairs, num_tables, num_rounds, slack.extra_meetings
    )
    _add_global_pairwise_unique(
        model, x, num_participants, num_tables, num_rounds, slack.extra_meetings
    )
    visited_any, distinct_pair_host = _add_host_diversity_vars(
        model, x, num_participants, num_tables, num_rounds, same_once_pairs, meet_host
    )

    # Objective: weighted sum (prioritize same-once satisfaction, then host diversity)
    alpha = 1000
    beta = 1
    gamma = 5
    diversity = (
        beta * sum(
            visited_any[(p, h)]
            for p in range(num_tables + 1, num_participants + 1)
            for h in range(1, num_tables + 1)
        )
        + gamma * sum(distinct_pair_host[(p, h)] for (p, h) in distinct_pair_host)
    )
    same_once = sum(meet[(i, r)] for i in range(len(same_once_pairs)) for r in range(num_rounds))
    cost = 0
    # One unit of cost outweighs the whole objective and every cost after it.
    weight = alpha * len(same_once_pairs) + (beta + gamma) * num_participants * num_tables + 1
    for variables in reversed(slack.costs):
        cost += weight * sum(variables)
        weight *= num_rounds * len(variables) + 1
    model.Maximize(alpha * (same_once - sum(slack.unsatisfied)) + diversity - cost)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(time_limit_seconds)
    solver.parameters.num_search_workers = 8
    if tradeoff is not None:
        seconds = time_limit_seconds / len(TRADEOFFS)
        hard_pairs = [] if slack.clashes else never_together_pairs
        seconds -= _hint_seats(
            model, x, num_participants, num_tables, num_rounds, hard_pairs, seconds / 2
        )
        solver.parameters.max_time_in_seconds = seconds
        # With symmetry detection, presolve took twice as long and lost the hinted seats.
        solver.parameters.symmetry_level = 0

    status = solver.Solve(model)

    assignments = _extract_assignments(solver, x, num_participants, num_tables, num_rounds)
    table_sizes_per_round = [
        [len(assignments[r][t]) for t in range(num_tables)] for r in range(num_rounds)
    ]
    satisfied_same_once, unsatisfied_same_once = _compute_same_once_stats(
        solver, meet, same_once_pairs, num_rounds
    )
    never_violations = _compute_never_violations(
        solver, x, never_together_pairs, num_tables, num_rounds
    )

    status_str = solver.StatusName(status) if hasattr(solver, "StatusName") else str(status)
    objective_value = (
        int(solver.ObjectiveValue())
        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE)
        else 0
    )

    result = {
        "participants": num_participants,
        "tables": num_tables,
        "rounds": num_rounds,
        "table_sizes": table_sizes,
        "table_sizes_per_round": table_sizes_per_round,
        "assignments": assignments,
        "satisfied_same_once_pairs": satisfied_same_once,
        "unsatisfied_same_once_pairs": unsatisfied_same_once,
        "never_together_violations": never_violations,
        "objective_value": objective_value,
        "solver_status": status_str,
    }
    if tradeoff is not None:
        limited = set(same_once_pairs)
        repeated_pairs = [
            [u, v] for (u, v), count in sorted(_count_meetings(assignments).items())
            if count > 1 and (u > num_tables or (u, v) in limited)
        ]
        # A schedule that breaks no rule is a normal result, not a trade-off.
        if repeated_pairs or never_violations or not is_solved(result):
            result["tradeoff"] = tradeoff
            result["repeated_pairs"] = repeated_pairs
        if is_solved(result):
            # The solver's own value also contains the cost.
            result["objective_value"] = alpha * len(satisfied_same_once) + solver.Value(diversity)
    return result
