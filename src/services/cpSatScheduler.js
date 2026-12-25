const SOLUTION_STATUSES = new Set(['OPTIMAL', 'FEASIBLE']);

function getPairEndpoints(pair) {
  if (Array.isArray(pair)) {
    return pair.length === 2 ? pair : null;
  }

  if (!pair || typeof pair !== 'object') {
    return null;
  }

  if (!Object.hasOwn(pair, 'u') || !Object.hasOwn(pair, 'v')) {
    return null;
  }

  return [pair.u, pair.v];
}

function isValidPair(endpoints, participants) {
  const [left, right] = endpoints;
  return (
    Number.isSafeInteger(left) &&
    Number.isSafeInteger(right) &&
    left !== right &&
    left >= 1 &&
    right >= 1 &&
    left <= participants &&
    right <= participants
  );
}

export function normalizePairs(pairs, participants) {
  if (!Array.isArray(pairs)) {
    return [];
  }

  const seen = new Set();
  const normalized = [];
  for (const pair of pairs) {
    const endpoints = getPairEndpoints(pair);
    if (!endpoints || !isValidPair(endpoints, participants)) {
      continue;
    }

    const [left, right] = endpoints;
    const normalizedPair = left < right ? [left, right] : [right, left];
    const key = `${normalizedPair[0]}:${normalizedPair[1]}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    normalized.push(normalizedPair);
  }

  return normalized;
}

function readDimensions(input) {
  const participants = Number(input.participants);
  const tables = Number(input.tables);
  const rounds = Number(input.rounds);

  if (!Number.isSafeInteger(participants) || !Number.isSafeInteger(tables)) {
    throw new TypeError('participants and tables must be integers');
  }
  if (!Number.isSafeInteger(rounds)) {
    throw new TypeError('rounds must be an integer');
  }
  if (participants < tables || tables < 1 || rounds < 1) {
    throw new RangeError(
      'participants must be at least tables, and tables and rounds must be positive'
    );
  }

  return { participants, tables, rounds };
}

function computeTableSizes(participants, tables) {
  const base = Math.floor(participants / tables);
  const remainder = participants % tables;
  return Array.from(
    { length: tables },
    (_value, tableIndex) => base + (tableIndex < remainder ? 1 : 0)
  );
}

function makeVariableGrid(participants, tables, rounds) {
  return Array.from({ length: participants + 1 }, () =>
    Array.from({ length: tables + 1 }, () => new Array(rounds))
  );
}

function addConjunction(model, name, left, right) {
  const together = model.newBoolVar(name);
  model.add(together.le(left));
  model.add(together.le(right));
  model.add(together.ge(left.plus(right).minus(1)));
  return together;
}

function atMostOnce(slackVariable) {
  return slackVariable ? slackVariable.plus(1) : 1;
}

function addTableBalance(model, LinearExpr, x, participants, tables, rounds) {
  const sizes = Array.from({ length: tables + 1 }, () => new Array(rounds));
  const minSizes = new Array(rounds);
  const maxSizes = new Array(rounds);

  for (let round = 0; round < rounds; round += 1) {
    minSizes[round] = model.newIntVar(0, participants, `min_size_r${round}`);
    maxSizes[round] = model.newIntVar(0, participants, `max_size_r${round}`);

    for (let table = 1; table <= tables; table += 1) {
      const count = model.newIntVar(
        0,
        participants,
        `size_t${table}_r${round}`
      );
      sizes[table][round] = count;
      model.add(
        LinearExpr.sum(
          Array.from(
            { length: participants },
            (_value, index) => x[index + 1][table][round]
          )
        ).eq(count)
      );
      model.add(count.ge(minSizes[round]));
      model.add(count.le(maxSizes[round]));
    }

    model.add(maxSizes[round].minus(minSizes[round]).le(1));
  }

  return sizes;
}

function addSameOnce(
  model,
  LinearExpr,
  x,
  sameOncePairs,
  tables,
  rounds,
  extraMeetings
) {
  const togetherByPairAndTableRound = new Map();
  const meetByPairAndRound = [];
  const meetByPairAndHost = new Map();

  for (let pairIndex = 0; pairIndex < sameOncePairs.length; pairIndex += 1) {
    const [left, right] = sameOncePairs[pairIndex];
    const meetThisPairByRound = [];

    for (let round = 0; round < rounds; round += 1) {
      const tableVars = [];
      for (let table = 1; table <= tables; table += 1) {
        const together = addConjunction(
          model,
          `same_once_pair_i${pairIndex}_t${table}_r${round}`,
          x[left][table][round],
          x[right][table][round]
        );
        togetherByPairAndTableRound.set(
          `${pairIndex}:${table}:${round}`,
          together
        );
        tableVars.push(together);
      }

      const meet = model.newBoolVar(`meet_i${pairIndex}_r${round}`);
      model.addMaxEquality(meet, tableVars);
      meetThisPairByRound.push(meet);
    }

    model.add(
      LinearExpr.sum(meetThisPairByRound).le(
        atMostOnce(extraMeetings?.get(`${left}:${right}`))
      )
    );
    meetByPairAndRound.push(meetThisPairByRound);

    for (let host = 1; host <= tables; host += 1) {
      const meetHost = model.newBoolVar(`meet_host_i${pairIndex}_h${host}`);
      model.addMaxEquality(
        meetHost,
        Array.from({ length: rounds }, (_value, round) =>
          togetherByPairAndTableRound.get(`${pairIndex}:${host}:${round}`)
        )
      );
      meetByPairAndHost.set(`${pairIndex}:${host}`, meetHost);
    }
  }

  return { meetByPairAndRound, meetByPairAndHost };
}

function addGlobalPairwiseUnique(
  model,
  LinearExpr,
  x,
  participants,
  tables,
  rounds,
  extraMeetings
) {
  const togetherByPair = new Map();

  for (let left = tables + 1; left <= participants; left += 1) {
    for (let right = left + 1; right <= participants; right += 1) {
      const pairVars = [];
      for (let table = 1; table <= tables; table += 1) {
        for (let round = 0; round < rounds; round += 1) {
          pairVars.push(
            addConjunction(
              model,
              `pair_u${left}_v${right}_t${table}_r${round}`,
              x[left][table][round],
              x[right][table][round]
            )
          );
        }
      }
      model.add(
        LinearExpr.sum(pairVars).le(
          atMostOnce(extraMeetings?.get(`${left}:${right}`))
        )
      );
      togetherByPair.set(`${left}:${right}`, pairVars);
    }
  }

  return togetherByPair;
}

function addHostDiversity(
  model,
  x,
  sameOncePairs,
  meetByPairAndHost,
  participants,
  tables,
  rounds
) {
  const visitedAny = new Map();
  for (
    let participant = tables + 1;
    participant <= participants;
    participant += 1
  ) {
    for (let host = 1; host <= tables; host += 1) {
      const visited = model.newBoolVar(`visited_p${participant}_h${host}`);
      model.addMaxEquality(
        visited,
        Array.from(
          { length: rounds },
          (_value, round) => x[participant][host][round]
        )
      );
      visitedAny.set(`${participant}:${host}`, visited);
    }
  }

  const pairIndexesByParticipant = new Map();
  for (let pairIndex = 0; pairIndex < sameOncePairs.length; pairIndex += 1) {
    for (const participant of sameOncePairs[pairIndex]) {
      const indexes = pairIndexesByParticipant.get(participant) ?? [];
      indexes.push(pairIndex);
      pairIndexesByParticipant.set(participant, indexes);
    }
  }

  const distinctPairHost = new Map();
  for (const [participant, pairIndexes] of pairIndexesByParticipant) {
    for (let host = 1; host <= tables; host += 1) {
      const pairHostVars = pairIndexes.map((pairIndex) =>
        meetByPairAndHost.get(`${pairIndex}:${host}`)
      );
      if (pairHostVars.length === 0) {
        continue;
      }

      const pairHostUsed = model.newBoolVar(
        `pair_host_used_p${participant}_h${host}`
      );
      model.addMaxEquality(pairHostUsed, pairHostVars);
      distinctPairHost.set(`${participant}:${host}`, pairHostUsed);
    }
  }

  return { visitedAny, distinctPairHost };
}

function addParticipantVariables(model, x, participants, tables, rounds) {
  for (let participant = 1; participant <= participants; participant += 1) {
    for (let table = 1; table <= tables; table += 1) {
      for (let round = 0; round < rounds; round += 1) {
        x[participant][table][round] = model.newBoolVar(
          `x_${participant}_t${table}_r${round}`
        );
      }
    }
  }
}

function addOneTablePerParticipantAndRound(
  model,
  x,
  participants,
  tables,
  rounds
) {
  for (let participant = 1; participant <= participants; participant += 1) {
    for (let round = 0; round < rounds; round += 1) {
      model.addExactlyOne(
        Array.from(
          { length: tables },
          (_value, index) => x[participant][index + 1][round]
        )
      );
    }
  }
}

function fixHostAssignments(model, x, tables, rounds) {
  for (let host = 1; host <= tables; host += 1) {
    for (let round = 0; round < rounds; round += 1) {
      for (let table = 1; table <= tables; table += 1) {
        model.add(x[host][table][round].eq(table === host ? 1 : 0));
      }
    }
  }
}

function applyNeverTogetherConstraints(
  model,
  x,
  pairs,
  tables,
  rounds,
  clashes
) {
  for (const [left, right] of pairs) {
    for (let round = 0; round < rounds; round += 1) {
      for (let table = 1; table <= tables; table += 1) {
        model.add(
          x[left][table][round]
            .plus(x[right][table][round])
            .le(atMostOnce(clashes?.get(`${left}:${right}:${round}`)))
        );
      }
    }
  }
}

function buildObjectiveExpression(
  cpSatApi,
  meetByPairAndRound,
  visitedAny,
  distinctPairHost,
  slackTerms
) {
  const objectiveTerms = [...slackTerms];
  for (const meetVars of meetByPairAndRound) {
    for (const variable of meetVars) {
      objectiveTerms.push(cpSatApi.LinearExpr.term(variable, 1000));
    }
  }
  for (const variable of visitedAny.values()) {
    objectiveTerms.push(cpSatApi.LinearExpr.term(variable, 1));
  }
  for (const variable of distinctPairHost.values()) {
    objectiveTerms.push(cpSatApi.LinearExpr.term(variable, 5));
  }

  return objectiveTerms.length === 0
    ? cpSatApi.LinearExpr.constant(0)
    : cpSatApi.LinearExpr.sum(objectiveTerms);
}

function buildSlackTerms(
  LinearExpr,
  { unsatisfied = [], costs = [] },
  sameOncePairs,
  participants,
  tables,
  rounds
) {
  const terms = unsatisfied.map((variable) => LinearExpr.term(variable, -1000));
  // One unit of cost outweighs the whole objective and every cost after it.
  let weight = 1000 * sameOncePairs.length + 6 * participants * tables + 1;
  for (const variables of costs.toReversed()) {
    for (const variable of variables) {
      terms.push(LinearExpr.term(variable, -weight));
    }
    weight *= rounds * variables.length + 1;
  }
  return terms;
}

// relax may return variables that let one kind of rule bend. See tradeoffs.js.
export function buildCpSatModel(input, cpSatApi, relax = () => ({})) {
  if (!cpSatApi?.CpModel || !cpSatApi?.LinearExpr) {
    throw new TypeError('buildCpSatModel requires CpModel and LinearExpr');
  }

  const { participants, tables, rounds } = readDimensions(input);
  const sameOncePairs = normalizePairs(input.same_once_pairs, participants);
  const neverTogetherPairs = normalizePairs(
    input.never_together_pairs,
    participants
  );
  const model = new cpSatApi.CpModel();
  const x = makeVariableGrid(participants, tables, rounds);
  addParticipantVariables(model, x, participants, tables, rounds);
  const slack = relax({
    model,
    LinearExpr: cpSatApi.LinearExpr,
    participants,
    tables,
    rounds,
    sameOncePairs,
    neverTogetherPairs,
  });
  addOneTablePerParticipantAndRound(model, x, participants, tables, rounds);

  const tableSizeVars = addTableBalance(
    model,
    cpSatApi.LinearExpr,
    x,
    participants,
    tables,
    rounds
  );
  fixHostAssignments(model, x, tables, rounds);
  applyNeverTogetherConstraints(
    model,
    x,
    neverTogetherPairs,
    tables,
    rounds,
    slack.clashes
  );

  const { meetByPairAndRound, meetByPairAndHost } = addSameOnce(
    model,
    cpSatApi.LinearExpr,
    x,
    sameOncePairs,
    tables,
    rounds,
    slack.extraMeetings
  );
  const globalPairVars = addGlobalPairwiseUnique(
    model,
    cpSatApi.LinearExpr,
    x,
    participants,
    tables,
    rounds,
    slack.extraMeetings
  );
  const { visitedAny, distinctPairHost } = addHostDiversity(
    model,
    x,
    sameOncePairs,
    meetByPairAndHost,
    participants,
    tables,
    rounds
  );

  model.maximize(
    buildObjectiveExpression(
      cpSatApi,
      meetByPairAndRound,
      visitedAny,
      distinctPairHost,
      buildSlackTerms(
        cpSatApi.LinearExpr,
        slack,
        sameOncePairs,
        participants,
        tables,
        rounds
      )
    )
  );

  return {
    model,
    x,
    tableSizeVars,
    tableSizes: computeTableSizes(participants, tables),
    participants,
    tables,
    rounds,
    sameOncePairs,
    neverTogetherPairs,
    globalPairVars,
    meetByPairAndRound,
    meetByPairAndHost,
    visitedAny,
    distinctPairHost,
    hardNeverTogetherPairs: slack.clashes ? [] : neverTogetherPairs,
  };
}

export function hasSolution(status) {
  return SOLUTION_STATUSES.has(status);
}

function pairSharesTable(assignments, left, right, round) {
  return assignments[round].some(
    (table) => table.includes(left) && table.includes(right)
  );
}

function getSolverStatus(solver, status) {
  return typeof solver.statusName === 'function'
    ? solver.statusName(status)
    : String(status);
}

function createAssignments(modelData, solver) {
  const assignments = [];

  for (let round = 0; round < modelData.rounds; round += 1) {
    const roundTables = Array.from({ length: modelData.tables }, () => []);
    for (let table = 1; table <= modelData.tables; table += 1) {
      for (
        let participant = 1;
        participant <= modelData.participants;
        participant += 1
      ) {
        if (
          Number(solver.value(modelData.x[participant][table][round])) === 1
        ) {
          roundTables[table - 1].push(participant);
        }
      }
    }
    assignments.push(roundTables);
  }

  return assignments;
}

function classifySameOncePairs(sameOncePairs, assignments) {
  const satisfiedSameOncePairs = [];
  const unsatisfiedSameOncePairs = [];

  for (const pair of sameOncePairs) {
    const [left, right] = pair;
    const meetingCount = assignments.reduce(
      (count, _roundTables, round) =>
        count + Number(pairSharesTable(assignments, left, right, round)),
      0
    );
    if (meetingCount === 1) {
      satisfiedSameOncePairs.push(pair);
    } else {
      unsatisfiedSameOncePairs.push(pair);
    }
  }

  return { satisfiedSameOncePairs, unsatisfiedSameOncePairs };
}

function findNeverTogetherViolations(pairs, assignments) {
  const violations = [];
  for (const pair of pairs) {
    const [left, right] = pair;
    const shareAnyTable = assignments.some((_roundTables, round) =>
      pairSharesTable(assignments, left, right, round)
    );
    if (shareAnyTable) {
      violations.push(pair);
    }
  }

  return violations;
}

export function mapCpSatResponse(input, modelData, solver, status) {
  const solverStatus = getSolverStatus(solver, status);
  const resultHasSolution = hasSolution(solverStatus);
  const assignments = resultHasSolution
    ? createAssignments(modelData, solver)
    : [];
  const tableSizesPerRound = assignments.map((roundTables) =>
    roundTables.map((table) => table.length)
  );
  const { satisfiedSameOncePairs, unsatisfiedSameOncePairs } =
    classifySameOncePairs(modelData.sameOncePairs, assignments);
  const neverTogetherViolations = resultHasSolution
    ? findNeverTogetherViolations(modelData.neverTogetherPairs, assignments)
    : [];

  return {
    participants: modelData.participants,
    tables: modelData.tables,
    rounds: modelData.rounds,
    table_sizes: modelData.tableSizes,
    table_sizes_per_round: tableSizesPerRound,
    assignments,
    satisfied_same_once_pairs: satisfiedSameOncePairs,
    unsatisfied_same_once_pairs: unsatisfiedSameOncePairs,
    never_together_violations: neverTogetherViolations,
    objective_value: resultHasSolution
      ? Math.trunc(solver.objectiveValue())
      : 0,
    solver_status: solverStatus,
  };
}

// Guests sit in rows of one per table. Each row shifts by its own number every
// round, and one more round seats each row together.
function rotationTable(participant, round, tables) {
  if (participant <= tables) return participant;
  const column = participant - tables - 1;
  const row = Math.floor(column / tables);
  const turn = round % (tables + 1);
  return ((turn === tables ? row : column + turn * row) % tables) + 1;
}

// Hints the seating closest to the rotation that keeps the hard rules.
async function hintSeats(cpSatApi, modelData, maxSeconds) {
  const { participants, tables, rounds } = modelData;
  const { LinearExpr } = cpSatApi;
  const model = new cpSatApi.CpModel();
  const seats = makeVariableGrid(participants, tables, rounds);
  addParticipantVariables(model, seats, participants, tables, rounds);
  addOneTablePerParticipantAndRound(model, seats, participants, tables, rounds);
  addTableBalance(model, LinearExpr, seats, participants, tables, rounds);
  fixHostAssignments(model, seats, tables, rounds);
  applyNeverTogetherConstraints(
    model,
    seats,
    modelData.hardNeverTogetherPairs,
    tables,
    rounds
  );
  model.maximize(
    LinearExpr.sum(
      seats
        .slice(1)
        .flatMap((byTable, index) =>
          Array.from(
            { length: rounds },
            (_value, round) =>
              byTable[rotationTable(index + 1, round, tables)][round]
          )
        )
    )
  );

  const solver = new cpSatApi.CpSolver();
  solver.parameters.maxTimeInSeconds = maxSeconds;
  solver.parameters.numSearchWorkers = 1;
  const status = getSolverStatus(solver, await solver.solve(model));
  if (hasSolution(status)) {
    const targets = modelData.x.flat(2);
    seats.flat(2).forEach((seat, index) => {
      modelData.model.addHint(targets[index], solver.value(seat));
    });
  }
  return solver.wallTime;
}

export async function solveSchedule(
  input,
  { cpSatApi, relax, timeShare = 1 } = {}
) {
  const api = cpSatApi ?? (await import('or-tools-wasm/cp-sat'));
  const modelData = buildCpSatModel(input, api, relax);
  const solver = new api.CpSolver();
  const timeLimitSeconds = Number(input.time_limit_seconds ?? 60);
  if (!Number.isSafeInteger(timeLimitSeconds) || timeLimitSeconds < 1) {
    throw new RangeError('time_limit_seconds must be a positive integer');
  }
  let seconds = timeLimitSeconds * timeShare;
  if (relax) {
    seconds -= await hintSeats(api, modelData, seconds / 2);
    // With symmetry detection, presolve took twice as long and lost the hinted seats.
    solver.parameters.symmetryLevel = 0;
  }
  solver.parameters.maxTimeInSeconds = seconds;
  solver.parameters.numSearchWorkers = 1;

  const status = await solver.solve(modelData.model);
  const result = mapCpSatResponse(input, modelData, solver, status);
  if (relax && hasSolution(result.solver_status)) {
    const total = (variables) =>
      Number(solver.value(api.LinearExpr.sum([...variables.values()])));
    // The solver's own value also contains the cost.
    result.objective_value =
      1000 * result.satisfied_same_once_pairs.length +
      total(modelData.visitedAny) +
      5 * total(modelData.distinctPairHost);
  }
  return result;
}
