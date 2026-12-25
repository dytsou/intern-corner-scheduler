import { hasSolution, solveSchedule } from './cpSatScheduler.js';
import { findName } from './roster.js';

function relaxRepeat({
  model,
  LinearExpr,
  participants,
  tables,
  rounds,
  sameOncePairs,
}) {
  const extraMeetings = new Map();
  const addExtraMeetings = (left, right) => {
    const key = `${left}:${right}`;
    if (!extraMeetings.has(key)) {
      extraMeetings.set(
        key,
        model.newIntVar(0, rounds - 1, `extra_${left}_${right}`)
      );
    }
    return extraMeetings.get(key);
  };

  const unsatisfied = sameOncePairs.flatMap(([left, right]) => {
    // A same-once pair that meets again counts as 0 meetings, not as 1.
    const extra = addExtraMeetings(left, right);
    const again = model.newBoolVar(`again_${left}_${right}`);
    model.add(extra.le(LinearExpr.term(again, rounds)));
    return [extra, again];
  });
  for (let left = tables + 1; left <= participants; left += 1) {
    for (let right = left + 1; right <= participants; right += 1) {
      addExtraMeetings(left, right);
    }
  }

  return { extraMeetings, unsatisfied, costs: [[...extraMeetings.values()]] };
}

function relaxNeverTogether({ model, rounds, neverTogetherPairs }) {
  const clashes = new Map();
  const dropped = neverTogetherPairs.map(([left, right]) => {
    const drop = model.newBoolVar(`drop_${left}_${right}`);
    for (let round = 0; round < rounds; round += 1) {
      const clash = model.newBoolVar(`clash_${left}_${right}_r${round}`);
      model.add(clash.le(drop));
      clashes.set(`${left}:${right}:${round}`, clash);
    }
    return drop;
  });

  return { clashes, costs: [dropped, [...clashes.values()]] };
}

function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function listPairs({ roster }, pairs) {
  const shown = pairs
    .slice(0, 3)
    .map((pair) => pair.map((id) => findName(roster, id) ?? id).join(' × '));
  if (pairs.length > 3) {
    shown.push(`${pairs.length - 3} more`);
  }
  return shown.join(', ');
}

function countMeetings({ assignments }, [left, right]) {
  return assignments.filter((tables) =>
    tables.some((table) => table.includes(left) && table.includes(right))
  ).length;
}

function sumMeetings(schedule, pairs) {
  return pairs.reduce((sum, pair) => sum + countMeetings(schedule, pair), 0);
}

function describeRepeatCost(schedule) {
  const pairs = schedule.repeated_pairs;
  const extra = sumMeetings(schedule, pairs) - pairs.length;
  return `${plural(extra, 'extra meeting')} (${listPairs(schedule, pairs)}).`;
}

function describeNeverTogetherCost(schedule) {
  const pairs = schedule.never_together_violations;
  const rules = plural(pairs.length, 'never-together rule');
  const meetings = plural(sumMeetings(schedule, pairs), 'meeting');
  return `${rules} dropped (${listPairs(schedule, pairs)}), ${meetings} in total.`;
}

export const TRADEOFFS = {
  repeat: {
    label: 'Let people meet more than once',
    keeps: 'Every never-together rule is kept.',
    relax: relaxRepeat,
    describeCost: describeRepeatCost,
  },
  never_together: {
    label: 'Drop never-together rules',
    keeps: 'No two guests meet more than once.',
    relax: relaxNeverTogether,
    describeCost: describeNeverTogetherCost,
  },
};

export const NO_TRADEOFF =
  'Changing a single kind of rule was not enough to find a schedule. Try fewer rounds, more tables, or fewer never-together pairs.';

export function describeTradeoff(schedule) {
  const { describeCost, keeps } = TRADEOFFS[schedule.tradeoff];
  const parts = [describeCost(schedule), keeps];
  const satisfied = schedule.satisfied_same_once_pairs.length;
  const total = satisfied + schedule.unsatisfied_same_once_pairs.length;
  if (total > 0) {
    parts.push(`Same-once pairs satisfied: ${satisfied} of ${total}.`);
  }
  if (schedule.solver_status === 'FEASIBLE') {
    parts.push('This may not be the lowest cost.');
  }
  return parts.join(' ');
}

export function describeFailure(solverStatus, timeLimitSeconds) {
  return solverStatus === 'INFEASIBLE'
    ? 'No schedule can keep every rule.'
    : `No schedule that keeps every rule was found within ${plural(timeLimitSeconds, 'second')}. A longer time limit may find one.`;
}

function findRepeatedPairs(schedule) {
  const pairs = [
    ...schedule.satisfied_same_once_pairs,
    ...schedule.unsatisfied_same_once_pairs,
  ].filter(([left]) => left <= schedule.tables);
  for (
    let left = schedule.tables + 1;
    left <= schedule.participants;
    left += 1
  ) {
    for (let right = left + 1; right <= schedule.participants; right += 1) {
      pairs.push([left, right]);
    }
  }
  return pairs.filter((pair) => countMeetings(schedule, pair) > 1);
}

export async function solveTradeoff(kind, input, { cpSatApi } = {}) {
  const schedule = await solveSchedule(input, {
    cpSatApi,
    relax: TRADEOFFS[kind].relax,
    timeShare: 1 / Object.keys(TRADEOFFS).length,
  });
  const repeatedPairs = findRepeatedPairs(schedule);
  // A schedule that breaks no rule is a normal result, not a trade-off.
  if (
    hasSolution(schedule.solver_status) &&
    repeatedPairs.length === 0 &&
    schedule.never_together_violations.length === 0
  ) {
    return schedule;
  }
  return { ...schedule, tradeoff: kind, repeated_pairs: repeatedPairs };
}

export async function solveWithTradeoffs(input, { cpSatApi, onStatus } = {}) {
  onStatus?.('solving');
  const schedule = await solveSchedule(input, { cpSatApi });
  if (!['INFEASIBLE', 'UNKNOWN'].includes(schedule.solver_status)) {
    return schedule;
  }

  const tradeoffs = [];
  for (const kind of Object.keys(TRADEOFFS)) {
    onStatus?.('tradeoff', kind);
    const option = await solveTradeoff(kind, input, { cpSatApi });
    if (!option.tradeoff) return option;
    tradeoffs.push(option);
  }
  return { ...schedule, tradeoffs };
}
