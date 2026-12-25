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
  await page.getByLabel('Paste a roster').fill(await readFile(fixture, 'utf8'));
  await page.getByRole('button', { name: 'Import roster' }).click();

  await expect(page.locator('.roster-summary')).toContainText(
    'People: 6, hosts: 2, same-once pairs: 2, never-together pairs: 1'
  );
  const participants = page.getByLabel('Number of Participants');
  await expect(participants).toHaveValue('6');
  await expect(participants).not.toBeEditable();
  await expect(page.getByLabel('Number of Tables')).toHaveValue('2');

  const neverTogether = page.getByRole('group', {
    name: 'Never-together pair 1',
  });
  await expect(
    neverTogether.getByLabel('Participant 1').locator('option:checked')
  ).toHaveText('Lee, Amy');
  await expect(
    neverTogether.getByLabel('Participant 2').locator('option:checked')
  ).toHaveText('張志豪');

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

test('imports a file again after a fix, and clears the names', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('roster.csv');
  await page.getByRole('tab', { name: 'CSV file' }).click();
  const fileInput = page.getByLabel('Choose a CSV file');
  const participants = page.getByLabel('Number of Participants');
  await participants.fill('9');

  await writeFile(file, 'name,host,same_once\nAnn,1,\nBob,,Zed\n');
  await fileInput.setInputFiles(file);
  await expect(page.getByRole('alert')).toContainText('Zed');
  await expect(participants).toHaveValue('9');
  await expect(participants).toBeEditable();
  // An empty input is what makes the browser report the same file again.
  await expect(fileInput).toHaveValue('');

  await writeFile(file, 'name,host,same_once\nAnn,1,\nBob,,Ann\n');
  await fileInput.setInputFiles(file);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.roster-summary')).toContainText('People: 2');
  await page.getByRole('tab', { name: 'Paste text' }).click();
  await expect(page.getByLabel('Paste a roster')).toHaveValue(/Bob,,Ann/);
  await expect(participants).toHaveValue('2');

  await page.getByRole('button', { name: 'Clear roster' }).click();
  await expect(page.locator('.roster-summary')).toHaveCount(0);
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
  await page.getByRole('tab', { name: 'CSV file' }).click();
  await page.getByLabel('Choose a CSV file').setInputFiles({
    name: 'big5.csv',
    mimeType: 'text/csv',
    // "name" and 王小明 as Excel in Taiwan saves them.
    buffer: Buffer.from('6e616d650aa4fda470a9fa0a', 'hex'),
  });
  await expect(page.getByRole('alert')).toContainText('CSV UTF-8');
  await page.getByRole('tab', { name: 'Paste text' }).click();
  await expect(page.getByLabel('Paste a roster')).toHaveValue('');
  await expect(page.getByLabel('Number of Participants')).toHaveValue('9');
});

test('the placeholder is a roster that imports', async ({ page }) => {
  const paste = page.getByLabel('Paste a roster');
  await paste.fill(await paste.getAttribute('placeholder'));
  await page.getByRole('button', { name: 'Import roster' }).click();

  await expect(page.locator('.roster-summary')).toContainText(
    'People: 4, hosts: 2, same-once pairs: 1, never-together pairs: 0'
  );
});

test('switches between pasting text and choosing a file', async ({ page }) => {
  const pasteTab = page.getByRole('tab', { name: 'Paste text' });
  const fileTab = page.getByRole('tab', { name: 'CSV file' });
  await expect(pasteTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Paste a roster')).toBeVisible();
  await expect(page.getByLabel('Choose a CSV file')).toBeHidden();

  await fileTab.click();
  await expect(fileTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Choose a CSV file')).toBeVisible();
  await expect(page.getByLabel('Paste a roster')).toBeHidden();

  await fileTab.press('ArrowLeft');
  await expect(pasteTab).toBeFocused();
  await expect(pasteTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Paste a roster')).toBeVisible();
});
