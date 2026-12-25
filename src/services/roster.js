import { normalizePairs } from './cpSatScheduler.js';

const COLUMNS = new Map([
  ['name', 'name'],
  ['姓名', 'name'],
  ['host', 'host'],
  ['桌長', 'host'],
  ['same_once', 'same_once'],
  ['同桌一次', 'same_once'],
  ['never_together', 'never_together'],
  ['不同桌', 'never_together'],
]);
const HOST_VALUES = new Set(['1', 'y', 'yes', 'true', 'v', 'x', '是']);
const GUEST_VALUES = new Set(['', '0', 'n', 'no', 'false', '否']);

function readRows(text) {
  const delimiter = text.includes('\t') ? '\t' : ',';
  const cellPattern = new RegExp(
    String.raw`(?:"([^"]*(?:""[^"]*)*)"|((?!")[^${delimiter}\r\n]*))(${delimiter}|\r\n?|\n|$)`,
    'y'
  );
  const rows = [[]];
  let end;
  do {
    const start = cellPattern.lastIndex;
    const match = cellPattern.exec(text);
    if (!match) {
      throw new Error(
        `Check the quotes in the roster, near ${text.slice(start, start + 30)}`
      );
    }
    const [, quoted, plain] = match;
    rows.at(-1).push((quoted?.replaceAll('""', '"') ?? plain).trim());
    end = match[3];
    if (end && end !== delimiter) {
      rows.push([]);
    }
  } while (end);

  return rows.filter((row) => row.some(Boolean));
}

function readPeople(rows) {
  const columns = rows[0].map((cell) =>
    COLUMNS.get(cell.toLowerCase().replaceAll(/[\s-]+/g, '_'))
  );
  if (!columns.includes('name')) {
    return rows.map((row) => {
      const cells = row.filter(Boolean);
      if (cells.length > 1) {
        throw new Error(
          `The row "${cells.join(', ')}" has more than one cell. Put one name per line, or add a header row with a "name" column.`
        );
      }
      return { name: cells[0] };
    });
  }

  for (const column of COLUMNS.values()) {
    if (columns.indexOf(column) !== columns.lastIndexOf(column)) {
      throw new Error(`The header row has more than one "${column}" column.`);
    }
  }
  return rows.slice(1).map((row) => {
    const person = Object.fromEntries(
      columns.map((column, index) => [column, row[index]])
    );
    if (!person.name) {
      throw new Error(
        `The row "${row.filter(Boolean).join(', ')}" has no name.`
      );
    }
    if (row.slice(columns.length).some(Boolean)) {
      throw new Error(
        `"${person.name}" has more cells than the header row. Put quotes around a cell that contains a comma.`
      );
    }
    return person;
  });
}

function isHost({ name, host = '' }) {
  const value = host.toLowerCase();
  if (HOST_VALUES.has(value)) return true;
  if (GUEST_VALUES.has(value)) return false;
  throw new Error(
    `"${name}" has an unknown host value "${host}". Use 1, or leave the cell empty.`
  );
}

function readPairs(people, column, ids) {
  const pairs = [];
  for (const person of people) {
    for (const cell of (person[column] ?? '').split(/[;；、,]/)) {
      const other = cell.trim();
      if (!other) continue;
      if (other === person.name) {
        throw new Error(`"${other}" is in their own ${column} cell.`);
      }
      if (!ids.has(other)) {
        throw new Error(
          `"${person.name}" has "${other}" in ${column}, who is not in the roster.`
        );
      }
      pairs.push([ids.get(person.name), ids.get(other)]);
    }
  }
  return normalizePairs(pairs, people.length);
}

export function parseRoster(text) {
  const rows = readRows(text.replace(/^\uFEFF/, ''));
  const people = rows.length > 0 ? readPeople(rows) : [];
  if (people.length === 0) {
    throw new Error('The roster is empty.');
  }

  // The scheduler requires hosts to be participants 1..b.
  const hostFlags = people.map(isHost);
  const hosts = hostFlags.filter(Boolean).length;
  let nextHost = 1;
  let nextGuest = hosts + 1;
  const ids = new Map();
  people.forEach(({ name }, index) => {
    if (ids.has(name)) {
      throw new Error(`"${name}" is in the roster more than once.`);
    }
    ids.set(name, hostFlags[index] ? nextHost++ : nextGuest++);
  });

  return {
    roster: Array.from(ids, ([name, id]) => ({ id, name })),
    hosts,
    same_once_pairs: readPairs(people, 'same_once', ids),
    never_together_pairs: readPairs(people, 'never_together', ids),
  };
}

export function findName(roster, id) {
  return roster?.find((person) => person.id === id)?.name;
}

function toCsvCell(value) {
  const cell = String(value);
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

export function scheduleToCsv({ participants, assignments, roster }) {
  const people =
    roster ??
    Array.from({ length: participants }, (_value, index) => ({
      id: index + 1,
      name: `P${index + 1}`,
    }));
  const rows = [
    ['name', ...assignments.map((_tables, round) => `round_${round + 1}`)],
    ...people.map(({ id, name }) => [
      name,
      ...assignments.map(
        (tables) => tables.findIndex((table) => table.includes(id)) + 1
      ),
    ]),
  ];
  return rows.map((row) => `${row.map(toCsvCell).join(',')}\r\n`).join('');
}
