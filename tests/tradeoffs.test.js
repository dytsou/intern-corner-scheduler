import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import * as cpSat from 'or-tools-wasm/cp-sat';
import { solveSchedule } from '../src/services/cpSatScheduler.js';
import {
  TRADEOFFS,
  describeFailure,
  describeTradeoff,
  solveTradeoff,
  solveWithTradeoffs,
} from '../src/services/tradeoffs.js';

const readmeInput = {
  participants: 6,
  tables: 2,
  rounds: 3,
  same_once_pairs: [[3, 5]],
  never_together_pairs: [[4, 6]],
  time_limit_seconds: 60,
};
const guestPairs = [
  [3, 4],
  [3, 5],
  [3, 6],
  [4, 5],
  [4, 6],
  [5, 6],
];

// The solver worker keeps the process alive.
after(() => cpSat.CpSat.setWorkerBridgeEnabled(false));

function countMeetings(schedule, [left, right]) {
  return schedule.assignments
    .flat()
    .filter((table) => table.includes(left) && table.includes(right)).length;
}

function assertSeating(schedule, rounds) {
  assert.equal(schedule.rounds, rounds);
  assert.equal(schedule.assignments.length, rounds);
  for (const [first, second] of schedule.assignments) {
    assert.deepEqual([...first, ...second].toSorted(), [1, 2, 3, 4, 5, 6]);
    assert.equal(first.length, 3);
    assert.ok(first.includes(1));
    assert.ok(second.includes(2));
  }
}

test('repeat keeps the never-together rule and counts the extra meetings', async () => {
  const schedule = await solveTradeoff('repeat', readmeInput);

  assertSeating(schedule, 3);
  assert.equal(schedule.tradeoff, 'repeat');
  assert.equal(countMeetings(schedule, [4, 6]), 0);
  assert.deepEqual(schedule.never_together_violations, []);
  const repeated = guestPairs.filter(
    (pair) => countMeetings(schedule, pair) > 1
  );
  assert.deepEqual(schedule.repeated_pairs, repeated);
  assert.equal(
    repeated.reduce((sum, pair) => sum + countMeetings(schedule, pair) - 1, 0),
    2
  );
  assert.match(describeTradeoff(schedule), /^2 extra meetings \(/);
});

test('never_together drops the rule and no guest pair meets twice', async () => {
  const schedule = await solveTradeoff('never_together', readmeInput);

  assertSeating(schedule, 3);
  assert.equal(schedule.tradeoff, 'never_together');
  assert.deepEqual(schedule.never_together_violations, [[4, 6]]);
  assert.deepEqual(schedule.repeated_pairs, []);
  for (const pair of guestPairs) {
    assert.equal(countMeetings(schedule, pair), 1);
  }
  assert.deepEqual(schedule.satisfied_same_once_pairs, [[3, 5]]);
  assert.equal(schedule.objective_value, 1000 + 5 * 2 + 7);
  assert.match(
    describeTradeoff(schedule),
    /^1 never-together rule dropped \(4 × 6\), 1 meeting in total\./
  );
});

test('a same-once pair is not the pair that meets twice', async () => {
  const schedule = await solveTradeoff('repeat', {
    ...readmeInput,
    same_once_pairs: [[3, 4]],
  });
  assert.equal(countMeetings(schedule, [3, 4]), 1);
  assert.deepEqual(schedule.satisfied_same_once_pairs, [[3, 4]]);
  assert.deepEqual(schedule.repeated_pairs, [
    [3, 6],
    [4, 5],
  ]);
});

test('only never_together helps a guest who may sit with no host', async () => {
  const rules = [
    [1, 3],
    [2, 3],
  ];
  const result = await solveWithTradeoffs({
    ...readmeInput,
    rounds: 2,
    same_once_pairs: [],
    never_together_pairs: rules,
  });
  assert.equal(result.solver_status, 'INFEASIBLE');
  const [repeat, neverTogether] = result.tradeoffs;
  assert.equal(repeat.solver_status, 'INFEASIBLE');
  assertSeating(neverTogether, 2);
  assert.deepEqual(
    rules.map((pair) => countMeetings(neverTogether, pair)).toSorted(),
    [0, 2]
  );
  assert.equal(neverTogether.never_together_violations.length, 1);
});

test('no kind helps when two kinds of rule are in the way', async () => {
  const result = await solveWithTradeoffs({
    ...readmeInput,
    rounds: 4,
    never_together_pairs: [
      [1, 3],
      [2, 3],
    ],
  });
  assert.deepEqual(
    result.tradeoffs.map(({ tradeoff, solver_status }) => [
      tradeoff,
      solver_status,
    ]),
    Object.keys(TRADEOFFS).map((kind) => [kind, 'INFEASIBLE'])
  );
});

test('a relaxed schedule that breaks no rule is the normal answer', async () => {
  const input = { ...readmeInput, never_together_pairs: [[1, 4]] };
  let timedOut = false;
  class TimeOutFirst extends cpSat.CpSolver {
    async solve(...args) {
      if (timedOut) return super.solve(...args);
      timedOut = true;
      return cpSat.CpSolverStatus.UNKNOWN;
    }
  }
  const steps = [];
  const result = await solveWithTradeoffs(input, {
    cpSatApi: { ...cpSat, CpSolver: TimeOutFirst },
    onStatus: (...step) => steps.push(step),
  });

  assert.equal(timedOut, true);
  assert.deepEqual(steps, [['solving'], ['tradeoff', 'repeat']]);
  assert.deepEqual(
    Object.keys(result),
    Object.keys(await solveSchedule(input))
  );
  assertSeating(result, 3);
  assert.equal(countMeetings(result, [1, 4]), 0);
  for (const pair of guestPairs) {
    assert.equal(countMeetings(result, pair), 1);
  }
});

test('offers nothing when every rule can be kept', async () => {
  const result = await solveWithTradeoffs({ ...readmeInput, rounds: 2 });
  assert.equal(result.solver_status, 'OPTIMAL');
  assert.equal('tradeoffs' in result, false);
  assert.equal('repeated_pairs' in result, false);
});

test('shortens long pair lists and names the people', () => {
  const pairs = [1, 2, 3, 4, 5].flatMap((left) =>
    [1, 2, 3, 4, 5]
      .filter((right) => right > left)
      .map((right) => [left, right])
  );
  const text = describeTradeoff({
    tradeoff: 'repeat',
    roster: [...'甲乙丙丁戊'].map((name, index) => ({ id: index + 1, name })),
    assignments: [[[1, 2, 3, 4, 5]], [[1, 2, 3, 4, 5]], [[1, 2]]],
    repeated_pairs: pairs,
    satisfied_same_once_pairs: [],
    unsatisfied_same_once_pairs: [],
    solver_status: 'FEASIBLE',
  });
  assert.ok(
    text.startsWith('11 extra meetings (甲 × 乙, 甲 × 丙, 甲 × 丁, 7 more).'),
    text
  );
});

test('does not call a time limit impossible', () => {
  const unknown = describeFailure('UNKNOWN', 45);
  assert.match(unknown, /within 45 seconds/);
  assert.match(unknown, /longer time limit may find one/);
  assert.doesNotMatch(unknown, /No schedule can/);
  assert.match(
    describeFailure('INFEASIBLE', 45),
    /No schedule can keep every rule/
  );
});
