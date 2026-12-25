import { expect, test } from '@playwright/test';

const roster = [
  'name,host,same_once,never_together',
  '林雅婷,1,,',
  '李怡君,1,,',
  '王小明,,張志豪,',
  '陳美玲,,,陳冠宇',
  '張志豪,,,',
  '陳冠宇,,,',
].join('\n');
const guestPairs = [
  ['王小明', '陳美玲'],
  ['王小明', '張志豪'],
  ['王小明', '陳冠宇'],
  ['陳美玲', '張志豪'],
  ['陳美玲', '陳冠宇'],
  ['張志豪', '陳冠宇'],
];

async function submit(page, { text, rounds, timeLimit }) {
  await page.getByRole('tab', { name: 'Paste names' }).click();
  await page.getByLabel('Names or CSV text').fill(text);
  await page.getByRole('button', { name: 'Import roster' }).click();
  await page.getByLabel('Number of Rounds').fill(String(rounds));
  await page.getByLabel('Time Limit (seconds)').fill(String(timeLimit));
  await page.getByRole('button', { name: 'Generate Schedule' }).click();
}

async function countMeetings(page, rounds) {
  const meetings = new Map(guestPairs.map((pair) => [pair.join(' × '), 0]));
  for (let round = 1; round <= rounds; round += 1) {
    await page.getByRole('button', { name: `Round ${round}` }).click();
    const tables = await page
      .locator('#results-section .table-card .participants-list')
      .allTextContents();
    for (const [left, right] of guestPairs) {
      if (
        tables.some((names) => names.includes(left) && names.includes(right))
      ) {
        const key = `${left} × ${right}`;
        meetings.set(key, meetings.get(key) + 1);
      }
    }
  }
  return meetings;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(() => window.crossOriginIsolated))
    .toBe(true);
});

test('offers both trade-offs, and an import clears them', async ({ page }) => {
  await submit(page, { text: roster, rounds: 3, timeLimit: 60 });

  const panel = page.getByRole('region', { name: 'No schedule yet' });
  await expect(panel.getByRole('alert')).toHaveText(
    'No schedule can keep every rule.'
  );
  await expect(panel).toBeFocused();
  await expect(panel.getByRole('button')).toHaveText([
    'Let people meet more than once',
    'Drop never-together rules',
  ]);
  await expect(page.getByLabel('Number of Rounds')).toHaveValue('3');

  await page.getByRole('button', { name: 'Import roster' }).click();
  await expect(panel).toHaveCount(0);
});

test('opens the schedule that lets people meet again', async ({ page }) => {
  await submit(page, { text: roster, rounds: 3, timeLimit: 60 });
  const choice = page.getByRole('button', {
    name: 'Let people meet more than once',
  });
  await expect(choice).toHaveAccessibleDescription(/^2 extra meetings \(/);
  await choice.focus();
  await page.keyboard.press('Enter');

  const notice = page.locator('.tradeoff-notice');
  await expect(notice).toBeFocused();
  await expect(notice).toContainText('does not keep every rule');
  await expect(notice).toContainText('2 extra meetings');

  const meetings = await countMeetings(page, 3);
  expect(meetings.get('陳美玲 × 陳冠宇')).toBe(0);
  const repeated = [...meetings].filter(([, count]) => count > 1);
  expect(repeated.reduce((sum, [, count]) => sum + count - 1, 0)).toBe(2);
  await expect(page.locator('.pair-badge.repeated')).toHaveText(
    repeated.map(([pair]) => pair)
  );
  await expect(notice).toBeVisible();
});

test('opens the schedule that drops a rule', async ({ page }) => {
  await submit(page, { text: roster, rounds: 3, timeLimit: 60 });
  await page.getByRole('button', { name: 'Drop never-together rules' }).click();

  await expect(page.locator('.tradeoff-notice')).toContainText(
    '1 never-together rule dropped (陳美玲 × 陳冠宇), 1 meeting in total.'
  );
  const meetings = await countMeetings(page, 3);
  expect([...meetings.values()]).toEqual([1, 1, 1, 1, 1, 1]);
  await expect(page.locator('.pair-badge.violation')).toHaveText([
    '陳美玲 × 陳冠宇',
  ]);

  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download CSV' }).click();
  expect((await downloading).suggestedFilename()).toBe('schedule.csv');
});

test('says what to change when no trade-off helps', async ({ page }) => {
  await submit(page, {
    text: roster.replace('王小明,,張志豪,', '王小明,,,林雅婷;李怡君'),
    rounds: 4,
    timeLimit: 60,
  });
  const panel = page.getByRole('region', { name: 'No schedule yet' });
  await expect(panel).toContainText('Try fewer rounds, more tables');
  await expect(panel.getByRole('button')).toHaveCount(0);
});

test('cancels while a trade-off is being solved', async ({ page }) => {
  // One guest may sit with no host, so the first solve fails at once. The
  // trade-off then has 30 people to improve until the 300 s limit.
  const hosts = ['H1', 'H2', 'H3', 'H4', 'H5'];
  const guests = Array.from({ length: 24 }, (_value, index) => `G${index}`);
  await submit(page, {
    text: [
      'name,host,never_together',
      ...hosts.map((name) => `${name},1,`),
      `Alone,,${hosts.join(';')}`,
      ...guests.map((name) => `${name},,`),
    ].join('\n'),
    rounds: 6,
    timeLimit: 300,
  });

  const loading = page.getByRole('dialog');
  await expect(
    loading.getByText('Trying a trade-off: Drop never-together rules')
  ).toBeVisible();
  await loading.getByRole('button', { name: 'Cancel generation' }).click();

  await expect(page.getByRole('status').first()).toHaveText(
    'Schedule generation was cancelled. The browser worker has stopped.'
  );
  await expect(
    page.getByRole('button', { name: 'Generate Schedule' })
  ).toBeEnabled();
  await expect(page.locator('#tradeoff-section')).toHaveCount(0);
});
