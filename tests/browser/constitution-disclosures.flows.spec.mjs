import { test, expect } from './fixtures.mjs';
import { fillBirthDate } from './birth-helpers.mjs';
import {
  answerConstitution, constitutionResultValues, expectConstitutionResults,
  expectConstitutionDisclosures,
} from './constitution-helpers.mjs';

const linkedResult = { result: true, snapshot: 'present', birthCandidates: 1 };

test('the available questionnaire stays in place when current context arrives', async ({ page }) => {
  const { promise: hold, resolve: release } = Promise.withResolvers();
  await page.route('**/api/v1/yunqi/learning/current', async route => {
    await hold;
    await route.fallback();
  });
  try {
    await page.goto('/yunqi/constitution');
    const card = page.getByRole('radio', { name: '男性量表', exact: true });
    await expect(card).toBeVisible();
    await expect(page.getByText('正在加载当前运气', { exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const source = page.locator('.constitution-source > summary');
    const positions = () => Promise.all([card.boundingBox(), source.boundingBox()]);
    const before = await positions();
    expect(before).not.toContain(null);
    release();
    await expect(page.locator('.constitution-context-rows .constitution-context-fact')).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await positions()).toEqual(before);
  } finally {
    release();
  }
});

async function linkedResultPage(page) {
  await page.goto('/yunqi/birth');
  await fillBirthDate(page, '1990-05-12');
  await page.getByRole('button', { name: '确认并对照', exact: true }).click();
  await page.getByRole('button', { name: '开始体质测评', exact: true }).click();
  const request = await answerConstitution(page, page, { values: constitutionResultValues });
  const response = await request.response();
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  await expectConstitutionResults(page, data);
}

for (const mutation of ['missing disclosure', 'empty snapshot cards']) {
  test(`the disclosure oracle rejects ${mutation} in a real birth-linked result`, async ({ page }, testInfo) => {
    await linkedResultPage(page);
    // This positive check establishes the actual successful UI before fault injection.
    await expectConstitutionDisclosures(page, testInfo, linkedResult);
    const details = page.locator('.constitution-context-details');
    await expect(details).toHaveCount(1);
    await expect(details.locator('.constitution-snapshot[data-kind="current"]')).toHaveCount(1);
    await expect(details.locator('.constitution-snapshot[data-kind="birth"]')).toHaveCount(1);
    const before = await details.evaluate(node => node.outerHTML);
    testInfo.annotations.push({
      type: 'controlled-dom-mutation',
      description: `Oracle regression only: ${mutation}; production component source is unchanged.`,
    });
    if (mutation === 'missing disclosure') await details.evaluate(node => node.remove());
    else await details.locator('.constitution-snapshot').evaluateAll(cards => cards.forEach(card => card.replaceChildren()));
    await testInfo.attach('constitution-disclosure-oracle-mutation', {
      body: JSON.stringify({
        mutation, expected: linkedResult, before,
        after: await page.locator('.constitution-notes').evaluate(node => node.outerHTML),
      }, null, 2),
      contentType: 'application/json',
    });
    // RED with the old helper: it resolves even though the real rendered UI is damaged.
    await expect(expectConstitutionDisclosures(page, undefined, linkedResult).catch(async error => {
      await testInfo.attach('constitution-disclosure-oracle-rejection', { body: error.message, contentType: 'text/plain' });
      throw error;
    })).rejects.toThrow();
  });
}

test('an unavailable current response explicitly permits absent snapshots through standalone scoring', async ({ page, diagnostics }, testInfo) => {
  const path = '/api/v1/yunqi/learning/current';
  diagnostics.allowHttpFailure(path, 503);
  await page.route('**' + path, route => route.fulfill({
    status: 503, contentType: 'application/json', body: '{}',
  }));
  const currentResponse = page.waitForResponse(response => new URL(response.url()).pathname === path);
  await page.goto('/yunqi/constitution');
  const currentStatus = (await currentResponse).status();
  expect(currentStatus).toBe(503);
  await expect(page.getByRole('alert')).toContainText('当前运气暂不可用，不影响量表作答');
  await expect(page.getByRole('radio', { name: '男性量表', exact: true })).toBeVisible();
  await expectConstitutionDisclosures(page, testInfo, {
    result: false, snapshot: 'absent', birthCandidates: 0,
  });
  const request = await answerConstitution(page, page, { values: constitutionResultValues });
  const response = await request.response();
  expect(response.status()).toBe(200);
  const { data } = await response.json();
  await expectConstitutionResults(page, data);
  await expectConstitutionDisclosures(page, testInfo, {
    result: true, snapshot: 'absent', birthCandidates: 0,
  });
  await testInfo.attach('constitution-current-unavailable-evidence', {
    body: JSON.stringify({
      currentStatus, scoringStatus: response.status(),
      resultVisible: await page.getByRole('region', { name: '体质测评结果', exact: true }).isVisible(),
      observedNotes: await page.locator('.constitution-notes').count(),
      observedSnapshots: await page.locator('.constitution-snapshot').count(),
      expected: { result: true, snapshot: 'absent', birthCandidates: 0 },
    }), contentType: 'application/json',
  });
});
