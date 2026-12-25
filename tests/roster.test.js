import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  findName,
  parseRoster,
  scheduleToCsv,
} from '../src/services/roster.js';

const fixture = new URL('./fixtures/roster.csv', import.meta.url);

// The same expectations are in tests/test_roster.py.
test('parses the shared fixture', async () => {
  assert.deepEqual(parseRoster(await readFile(fixture, 'utf8')), {
    roster: [
      { id: 3, name: '王小明' },
      { id: 1, name: '林雅婷' },
      { id: 4, name: '陳美玲' },
      { id: 2, name: 'Lee, Amy' },
      { id: 5, name: '張志豪' },
      { id: 6, name: 'Bob' },
    ],
    hosts: 2,
    same_once_pairs: [
      [3, 4],
      [4, 5],
    ],
    never_together_pairs: [[2, 5]],
  });
});

test('reads a plain list as one name per line', () => {
  assert.deepEqual(parseRoster('\uFEFFAnn\r\n\r\n Bob \r\nCy\r\n'), {
    roster: [
      { id: 1, name: 'Ann' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Cy' },
    ],
    hosts: 0,
    same_once_pairs: [],
    never_together_pairs: [],
  });
});

test('reads a tab paste with Chinese headers and every name separator', () => {
  const parsed = parseRoster(
    [
      '不同桌\t桌長\t姓名\t同桌一次',
      '\t\t甲\t乙；丙、丁,戊;乙',
      '丙\t是\t乙\t',
      '\t否\t丙',
      '\t\t丁',
      '\tV\t戊',
      '',
    ].join('\n')
  );
  assert.deepEqual(
    parsed.roster.map(({ id, name }) => [id, name]),
    [
      [3, '甲'],
      [1, '乙'],
      [4, '丙'],
      [5, '丁'],
      [2, '戊'],
    ]
  );
  assert.equal(parsed.hosts, 2);
  assert.deepEqual(parsed.same_once_pairs, [
    [1, 3],
    [3, 4],
    [3, 5],
    [2, 3],
  ]);
  assert.deepEqual(parsed.never_together_pairs, [[1, 4]]);
});

test('reads doubled quotes and a line break inside a quoted cell', () => {
  const { roster } = parseRoster(
    'name,note\r\n"Ann ""A"" Lin","two\r\nlines"\r\nBob "B" Wu,\r\n'
  );
  assert.deepEqual(
    roster.map(({ name }) => name),
    ['Ann "A" Lin', 'Bob "B" Wu']
  );
});

for (const [text, expected] of [
  ['', 'empty'],
  ['name,host\n,\n', 'empty'],
  ['Ann,Bob\n', 'Ann, Bob'],
  ['Ann,Bob\n', '"name" column'],
  ['name,host\nAnn,1\n,yes\n', 'yes'],
  ['name\nAnn\nBob\nAnn\n', 'Ann'],
  ['name,host\nAnn,maybe\n', 'maybe'],
  ['name,same_once\nAnn,Zed\n', 'Zed'],
  ['name,never_together\nAnn,Ann\n', 'Ann'],
  ['name,姓名\nAnn,Bob\n', '"name" column'],
  ['name,same_once\nAnn,Bob,Cy\nBob\nCy\n', 'Ann'],
  ['name\n"Ann\nBob\n', 'quotes'],
  ['name\n"Ann"x\n', 'quotes'],
]) {
  test(`rejects ${JSON.stringify(text)} and names ${expected}`, () => {
    assert.throws(
      () => parseRoster(text),
      (error) => error.message.includes(expected)
    );
  });
}

const assignments = [
  [
    [1, 3],
    [2, 4],
  ],
  [
    [1, 4],
    [2, 3],
  ],
];

test('exports rows in roster order and quotes only when needed', () => {
  const roster = [
    { id: 3, name: '王小明' },
    { id: 1, name: 'Lee, Amy' },
    { id: 4, name: 'Bob "B" Wu' },
    { id: 2, name: 'Cy' },
  ];
  assert.equal(
    scheduleToCsv({ participants: 4, assignments, roster }),
    [
      'name,round_1,round_2',
      '王小明,1,2',
      '"Lee, Amy",1,1',
      '"Bob ""B"" Wu",2,1',
      'Cy,2,2',
      '',
    ].join('\r\n')
  );
});

test('exports participant numbers when there is no roster', () => {
  assert.equal(
    scheduleToCsv({ participants: 4, assignments }),
    'name,round_1,round_2\r\nP1,1,1\r\nP2,2,2\r\nP3,1,2\r\nP4,2,1\r\n'
  );
});

test('finds a name by ID, and nothing without a roster', () => {
  assert.equal(findName([{ id: 2, name: 'Ann' }], 2), 'Ann');
  assert.equal(findName(undefined, 2), undefined);
});
