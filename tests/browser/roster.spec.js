import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const fixture = fileURLToPath(
  new URL('../fixtures/roster.csv', import.meta.url)
);
const names = ['王小明', '林雅婷', '陳美玲', 'Lee, Amy', '張志豪', 'Bob'];

async function readTables(page) {
  return page
    .locator('#results-section .table-card')
    .evaluateAll((cards) =>
      cards.map((card) =>
        Array.from(card.querySelectorAll('.participant-badge'), (badge) =>
          badge.textContent.replace(' (Host)', '')
        )
      )
    );
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(() => window.crossOriginIsolated))
    .toBe(true);
});

test('pastes a roster and downloads the schedule shown on screen', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Paste names' }).click();
  await page
    .getByLabel('Names or CSV text')
    .fill(await readFile(fixture, 'utf8'));
  await page.getByRole('button', { name: 'Import roster' }).click();

  await expect(page.locator('.roster-summary')).toContainText(
    'People: 6, hosts: 2, same-once pairs: 2, never-together pairs: 1'
  );
  await expect(page.getByLabel('Number of Participants')).toHaveCount(0);
  // The roster marks two hosts, so the tables come from them.
  await expect(page.getByLabel('Number of Tables')).toHaveCount(0);

  const neverTogether = page.getByRole('group', {
    name: 'Never-together pair 1',
  });
  await expect(neverTogether.getByLabel('Participant 1')).toHaveValue(
    'Lee, Amy'
  );
  await expect(neverTogether.getByLabel('Participant 2')).toHaveValue('張志豪');

  await page.getByLabel('Number of Rounds').fill('3');
  await page.getByLabel('Time Limit (seconds)').fill('10');
  await page.getByRole('button', { name: 'Generate Schedule' }).click();
  await expect(
    page.getByRole('heading', { name: 'Schedule Results' })
  ).toBeVisible();
  await expect(page.locator('.pair-badge.satisfied')).toHaveText([
    '王小明 × 陳美玲',
    '陳美玲 × 張志豪',
  ]);

  const rounds = [];
  for (let round = 1; round <= 3; round += 1) {
    await page.getByRole('button', { name: `Round ${round}` }).click();
    rounds.push(await readTables(page));
  }
  expect(rounds[0].flat().toSorted()).toEqual(names.toSorted());

  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download CSV' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('schedule.csv');
  const rows = names.map((name) => {
    const seats = rounds.map(
      (tables) => tables.findIndex((table) => table.includes(name)) + 1
    );
    return [name === 'Lee, Amy' ? '"Lee, Amy"' : name, ...seats].join(',');
  });
  expect(await readFile(await download.path(), 'utf8')).toBe(
    `\uFEFF${['name,round_1,round_2,round_3', ...rows, ''].join('\r\n')}`
  );
});

test('searches the dropdown and picks a pair with the keyboard or mouse', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Paste names' }).click();
  await page
    .getByLabel('Names or CSV text')
    .fill('王小明\n林雅婷\n陳美玲\nBob');
  await page.getByRole('button', { name: 'Import roster' }).click();
  await expect(page.locator('.roster-summary')).toContainText('People: 4');

  await page
    .getByRole('group', { name: 'Same-Once Pairs' })
    .getByRole('button', { name: '+ Add Pair' })
    .click();
  const pair = page.getByRole('group', { name: 'Same-once pair 1' });
  const first = pair.getByLabel('Participant 1');
  const second = pair.getByLabel('Participant 2');

  // Typing filters the list; Enter picks the highlighted match.
  await first.fill('林');
  await expect(page.getByRole('option')).toHaveText(['林雅婷']);
  await first.press('Enter');
  await expect(first).toHaveValue('林雅婷');

  // The first arrow key opens the full list; each further one moves the highlight.
  await second.press('ArrowDown');
  await second.press('ArrowDown');
  await second.press('ArrowDown');
  await expect(page.getByRole('option')).toHaveCount(4);
  await second.press('Enter');
  await expect(second).toHaveValue('陳美玲');

  // A click picks an option; Escape drops typing that was not picked.
  await second.fill('bo');
  await page.getByRole('option', { name: 'Bob' }).click();
  await expect(second).toHaveValue('Bob');
  await first.fill('王');
  await first.press('Escape');
  await expect(first).toHaveValue('林雅婷');

  // Two tables make the first two names hosts. 林雅婷 is a host, so she can meet Bob.
  await page.getByLabel('Number of Tables').fill('2');
  await page.getByLabel('Number of Rounds').fill('2');
  await page.getByLabel('Time Limit (seconds)').fill('10');
  await page.getByRole('button', { name: 'Generate Schedule' }).click();
  await expect(
    page.getByRole('heading', { name: 'Schedule Results' })
  ).toBeVisible();
  await expect(page.locator('.pair-badge.satisfied')).toHaveCount(1);
});

test('imports a file again after a fix, and clears the names', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('roster.csv');
  await page.getByRole('tab', { name: 'Import CSV' }).click();
  const fileInput = page.getByLabel('Choose a CSV file');

  await writeFile(file, 'name,host,same_once\nAnn,1,\nBob,,Zed\n');
  await fileInput.setInputFiles(file);
  await expect(page.getByRole('alert')).toContainText('Zed');
  // An empty input is what makes the browser report the same file again.
  await expect(fileInput).toHaveValue('');

  await writeFile(file, 'name,host,same_once\nAnn,1,\nBob,,Ann\n');
  await fileInput.setInputFiles(file);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.roster-summary')).toContainText('People: 2');
  await page.getByRole('tab', { name: 'Paste names' }).click();
  await expect(page.getByLabel('Names or CSV text')).toHaveValue(/Bob,,Ann/);
  await expect(page.getByLabel('Number of Participants')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear roster' }).click();
  await expect(page.locator('.roster-summary')).toHaveCount(0);
  const participants = page.getByLabel('Number of Participants');
  await expect(participants).toHaveValue('2');
  await expect(participants).toBeEditable();
  const pair = page.getByRole('group', { name: 'Same-once pair 1' });
  await expect(pair.getByRole('spinbutton')).toHaveCount(2);
  await expect(pair.getByLabel('Participant 2')).toHaveValue('2');
});

test('refuses a file that is not UTF-8 and keeps the form', async ({
  page,
}) => {
  await page.getByLabel('Number of Participants').fill('9');
  await page.getByRole('tab', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose a CSV file').setInputFiles({
    name: 'big5.csv',
    mimeType: 'text/csv',
    // "name" and 王小明 as Excel in Taiwan saves them.
    buffer: Buffer.from('6e616d650aa4fda470a9fa0a', 'hex'),
  });
  await expect(page.getByRole('alert')).toContainText('CSV UTF-8');
  await page.getByRole('tab', { name: 'Paste names' }).click();
  await expect(page.getByLabel('Names or CSV text')).toHaveValue('');
  await page.getByRole('tab', { name: 'Enter numbers' }).click();
  await expect(page.getByLabel('Number of Participants')).toHaveValue('9');
});

test('the names placeholder is a list that imports', async ({ page }) => {
  await page.getByRole('tab', { name: 'Paste names' }).click();
  const names = page.getByLabel('Names or CSV text');
  await names.fill(await names.getAttribute('placeholder'));
  await page.getByRole('button', { name: 'Import roster' }).click();

  await expect(page.locator('.roster-summary')).toContainText(
    'People: 4, hosts: 0, same-once pairs: 0, never-together pairs: 0'
  );
  // Without hosts, the tables stay for the user to type.
  await expect(page.getByLabel('Number of Tables')).toBeEditable();
});

test('the three modes: numbers, pasted names, and a CSV file', async ({
  page,
}) => {
  const numbersTab = page.getByRole('tab', { name: 'Enter numbers' });
  const participants = page.getByLabel('Number of Participants');
  await expect(numbersTab).toHaveAttribute('aria-selected', 'true');
  await expect(participants).toBeEditable();

  await page.getByRole('tab', { name: 'Paste names' }).click();
  await page.getByLabel('Names or CSV text').fill('Ann\nBen\nCy');
  await page.getByRole('button', { name: 'Import roster' }).click();
  await expect(page.locator('.roster-summary')).toContainText(
    'People: 3, hosts: 0'
  );
  await expect(participants).toHaveCount(0);

  // Back to numbers drops the names and shows the count again.
  await numbersTab.click();
  await expect(page.locator('.roster-summary')).toHaveCount(0);
  await expect(participants).toHaveValue('3');
  await expect(participants).toBeEditable();
  await page.getByRole('tab', { name: 'Import CSV' }).click();
  await expect(page.getByLabel('Choose a CSV file')).toBeVisible();
});

test('moves between the modes with the arrow keys', async ({ page }) => {
  const numbersTab = page.getByRole('tab', { name: 'Enter numbers' });
  const pasteTab = page.getByRole('tab', { name: 'Paste names' });
  const fileTab = page.getByRole('tab', { name: 'Import CSV' });

  await pasteTab.click();
  await expect(page.getByLabel('Names or CSV text')).toBeVisible();
  await expect(page.getByLabel('Choose a CSV file')).toBeHidden();

  await fileTab.click();
  await expect(fileTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Choose a CSV file')).toBeVisible();
  await expect(page.getByLabel('Names or CSV text')).toBeHidden();

  await fileTab.press('ArrowLeft');
  await expect(pasteTab).toBeFocused();
  await expect(page.getByLabel('Names or CSV text')).toBeVisible();

  // The first mode wraps around to the last one.
  await pasteTab.press('ArrowLeft');
  await expect(numbersTab).toBeFocused();
  await expect(numbersTab).toHaveAttribute('aria-selected', 'true');
  await numbersTab.press('ArrowLeft');
  await expect(fileTab).toBeFocused();
});

test('a roster without hosts clears the tables an earlier roster set', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Paste names' }).click();
  await page
    .getByLabel('Names or CSV text')
    .fill('name,host\nAnn,1\nBob,\nCy,');
  await page.getByRole('button', { name: 'Import roster' }).click();
  await expect(page.getByLabel('Number of Tables')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear roster' }).click();
  await expect(page.getByLabel('Number of Tables')).toHaveValue('1');

  await page.getByRole('tab', { name: 'Paste names' }).click();
  await page.getByLabel('Names or CSV text').fill('Ann\nBen\nCy');
  await page.getByRole('button', { name: 'Import roster' }).click();
  await expect(page.locator('.roster-summary')).toContainText(
    'People: 3, hosts: 0'
  );
  await expect(page.getByLabel('Number of Tables')).toHaveValue('');
  await expect(page.getByLabel('Number of Tables')).toBeEditable();
});
