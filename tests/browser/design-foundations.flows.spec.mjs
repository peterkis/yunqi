import { expectControlTransitions, foundationControlTransitions } from './motion-helpers.mjs';
import { readFileSync } from 'node:fs';
import { test, expect, settle, screenshot, scanAccessibility, waitForAnimations } from './fixtures.mjs';
import { answerConstitution } from './constitution-helpers.mjs';

const tokens = JSON.parse(readFileSync('docs/design/design-system/tokens.json', 'utf8'));
const surface = tokens.color.tokens.find(token => token.name === 'surface-page');
const metalRing = tokens.color.tokens.find(token => token.name === 'element-metal-ring');
const metalFill = tokens.color.tokens.find(token => token.name === 'element-metal-fill');
const rgb = hex => `rgb(${[1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16)).join(', ')})`;

test('opening the constitution standards uses the common fonts on a cold page', async ({ page }, testInfo) => {
  const fontRequests = [];
  page.on('request', request => {
    if (request.resourceType() === 'font') fontRequests.push(new URL(request.url()).pathname);
  });
  await page.goto('/yunqi/constitution');
  const request = await answerConstitution(page);
  expect((await request.response()).status()).toBe(200);
  const result = page.getByRole('region', { name: '体质测评结果', exact: true });
  await expect(result).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const beforeOpen = fontRequests.length;
  await result.getByRole('button', { name: '判定标准', exact: true }).click();
  await expect(result.getByText('偏颇质判定阈值', { exact: true })).toBeVisible();
  await expect(result.getByText('ƒx', { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const cdp = await page.context().newCDPSession(page);
  const painted = {};
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    for (const [selector, style] of [
      ['.constitution-standards > div:first-child h5', 'Sans'],
      ['.constitution-standards__formula-mark', 'Serif'],
    ]) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      painted[style] = fonts;
      expect.soft(fonts).toEqual([expect.objectContaining({
        isCustomFont: true, postScriptName: expect.stringMatching(new RegExp('^YunQiUI' + style + '(?:-|$)')),
      })]);
    }
    expect(fontRequests.slice(beforeOpen).filter(path => /\/Noto(?:Sans|Serif)SC-VF\.woff2$/.test(path))).toEqual([]);
  } finally {
    await cdp.detach();
    await testInfo.attach('standards-fonts', {
      body: JSON.stringify({ beforeOpen: fontRequests.slice(0, beforeOpen), afterOpen: fontRequests.slice(beforeOpen), painted }),
      contentType: 'application/json',
    });
  }
});

for (const theme of ['light', 'dark']) {
  test(`design foundations: ${theme} tokens, local fonts, keyboard and accessibility`, async ({ page, diagnostics }, testInfo) => {
    const fonts = new Set();
    page.on('request', request => {
      if (request.resourceType() === 'font') fonts.add(new URL(request.url()).pathname);
    });
    await page.setViewportSize({ width: 400, height: 900 });
    await page.goto('/src/test/design-foundations.html');
    await expect(page.getByRole('heading', { name: '运气通' })).toBeVisible();
    if (theme === 'dark') await page.getByRole('button', { name: '切换至深色主题' }).click();
    await settle(page);
    await waitForAnimations(page);

    const readMetrics = () => page.evaluate(() => {
      const style = selector => getComputedStyle(document.querySelector(selector));
      const height = selector => document.querySelector(selector).getBoundingClientRect().height;
      return {
        background: style('main').backgroundColor,
        primary: height('.ds-button--primary'), secondary: height('.ds-button--secondary'),
        text: height('.ds-button--text'), icon: height('.ds-button--icon'),
        header: height('.ds-panel-header'), option: height('.ds-scale-option'),
        segment: height('.ds-segmented-nav__link'),
        compactSegment: height('.ds-segmented-nav--compact .ds-segmented-nav__link'),
        dateInput: height('.ds-date-field input'),
        controlSegment: height('.ds-segmented-control--compact > button'),
        dot: height('.ds-element__dot'),
        compactDot: height('.ds-element--compact .ds-element__dot'),
        metalBorder: style('.ds-element__dot--metal').borderTopWidth,
        metalRing: style('.ds-element__dot--metal').boxShadow,
        compactMetalRing: style('.ds-element--compact .ds-element__dot--metal').boxShadow,
        metalFill: style('.ds-element__dot--metal').backgroundColor,
        chip: height('.ds-relation__chip'), compactChip: height('.ds-relation__chip--compact'),
        cardPadding: style('.ds-info-card').paddingTop,
        cardShadow: style('.ds-info-card').boxShadow,
        quoteFont: style('.ds-quote-block__original').fontFamily,
        readingFont: style('.ds-quote-block__reading').fontFamily,
        interpretationBorder: style('.ds-quote-block__interpretation').borderTopStyle,
        selectedBorder: style('.ds-scale-option[aria-checked="true"]').borderTopWidth,
        primaryPadding: style('.ds-button--primary').paddingLeft,
        primarySize: style('.ds-button--primary').fontSize,
        secondarySize: style('.ds-button--secondary').fontSize,
        textSize: style('.ds-button--text').fontSize,
        segmentSize: style('.ds-segmented-nav__link').fontSize,
        segmentInset: style('.ds-segmented-nav').paddingTop,
        headerTitleSize: style('.ds-panel-header__title').fontSize,
        headerTitleLine: style('.ds-panel-header__title').lineHeight,
        eyebrowSize: style('.ds-info-card__label').fontSize,
        metaSize: style('.ds-info-card__meta').fontSize,
        sourceSize: style('.ds-quote-block__source').fontSize,
        quoteSize: style('.ds-quote-block__original').fontSize,
        optionLabelOffsets: [...document.querySelectorAll('.ds-scale-option')].map(option => (
          option.querySelector('.ds-scale-option__label').getBoundingClientRect().left - option.getBoundingClientRect().left
        )),
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    let metrics;
    try {
      // Retry the complete measurement across initial stylesheet application.
      // Keep this gate and the C1 focus retries after removing demo transitions.
      await expect.poll(async () => {
        metrics = await readMetrics();
        return {
          ...metrics,
          optionCount: metrics.optionLabelOffsets.length,
          optionLabelPositions: new Set(metrics.optionLabelOffsets).size,
        };
      }).toMatchObject({
        background: rgb(surface.value[theme]),
        primary: 40, secondary: 40, text: 36, icon: 32, header: 52,
        option: 48, segment: 32, compactSegment: 30, dateInput: 36, controlSegment: 30, dot: 8, compactDot: 7,
        // Inspect the painted inset ring, not the rounded CSS border width.
        metalBorder: '0px',
        metalRing: `${rgb(metalRing.value[theme])} 0px 0px 0px 1.5px inset`,
        compactMetalRing: `${rgb(metalRing.value[theme])} 0px 0px 0px 1.5px inset`,
        metalFill: rgb(metalFill.value[theme]),
        chip: 22, compactChip: 20, cardPadding: '18px',
        cardShadow: 'none', interpretationBorder: 'dashed', selectedBorder: '2px', overflow: false,
        primaryPadding: '20px', primarySize: '14px', secondarySize: '14px', textSize: '14px', segmentSize: '14px',
        segmentInset: '3px', headerTitleSize: '14px', headerTitleLine: '17.5px',
        eyebrowSize: '12px', metaSize: '12px', sourceSize: '12px', quoteSize: '15px',
        optionCount: 5, optionLabelPositions: 1,
        quoteFont: expect.stringContaining('Noto Serif SC'),
        readingFont: expect.stringContaining('Noto Sans SC'),
      });
    } finally {
      if (metrics) {
        await testInfo.attach('foundation-metrics', { body: JSON.stringify({ theme, fonts: [...fonts], metrics }, null, 2), contentType: 'application/json' });
      }
    }
    // The fixture's U+202F status separator can also request the full sans font.
    const uiFonts = ['/fonts/YunQiUISans-VF.woff2', '/fonts/YunQiUISerif-VF.woff2'];
    expect([...fonts].filter(path => path !== '/fonts/NotoSansSC-VF.woff2').sort()).toEqual(uiFonts);
    expect(diagnostics.requests).toEqual([]);
    const quoteCard = page.getByRole('region', { name: '当下原文', exact: true });
    await expect(quoteCard.getByText('文献线索，非个体发病预测。', { exact: true })).toHaveCount(1);
    await expect(quoteCard.locator('.ds-quote-block > :last-child')).toHaveText('文献线索，非个体发病预测。');
    await expect(quoteCard.locator('.ds-quote-block__notice')).toHaveCSS('font-size', '12px');
    for (const [selector, fullOnlyProperty] of foundationControlTransitions) {
      await expectControlTransitions(page, page.locator(selector).first(), fullOnlyProperty);
    }
    await expect(page.locator('.ds-scale-option__key.num').first()).toHaveCSS('font-variant-numeric', 'tabular-nums');
    if (await page.evaluate(() => CSS.supports('text-spacing-trim', 'trim-start'))) {
      await expect(quoteCard.locator('blockquote').first()).toHaveCSS('text-spacing-trim', 'trim-start');
    }

    // Start before the quote, then verify the native summary's real Tab behavior.
    await page.getByRole('button', { name: '返回修改' }).focus();
    await page.keyboard.press('Tab');
    const summary = page.locator('.ds-quote-block__summary');
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.ds-quote-block__details')).toHaveAttribute('open', '');
    await page.keyboard.press('Space');
    await expect(page.locator('.ds-quote-block__details')).not.toHaveAttribute('open');
    await expect(summary).toHaveCSS('outline-width', '2px');
    await expect(summary).toHaveCSS('outline-offset', '2px');
    await expect(summary).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');

    const linkedCard = page.getByRole('region', { name: '量表入口', exact: true });
    const cardLink = linkedCard.getByRole('link', { name: '原文与释义', exact: true });
    await expect(linkedCard).toHaveJSProperty('tagName', 'SECTION');
    await expect(linkedCard.getByRole('link')).toHaveCount(1);
    await expect(cardLink).not.toHaveAttribute('aria-labelledby');
    await expect(cardLink).not.toHaveAttribute('aria-label');
    await expect(cardLink.locator('[aria-hidden="true"]')).toHaveText('›');
    await expect(linkedCard.getByText('展示样例', { exact: true })).toBeVisible();

    // The whole card supplies one tab stop: the visible text link.
    await page.keyboard.press('Tab');
    await expect(cardLink).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('radio', { name: '没有', exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(cardLink).toBeFocused();
    for (const target of [cardLink, linkedCard]) {
      await expect(target).toHaveCSS('outline-width', '2px');
      await expect(target).toHaveCSS('outline-offset', '2px');
      await expect(target).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
    }

    const fixtureUrl = page.url();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#scale$/);
    await page.goBack();
    await expect(page).toHaveURL(fixtureUrl);

    // Click the body outside the visible anchor text. This exercises real CSS
    // hit testing of the stretched ::after surface, which jsdom cannot perform.
    await linkedCard.scrollIntoViewIfNeeded();
    await waitForAnimations(page);
    const cardBody = await linkedCard.locator('.ds-info-card__content').boundingBox();
    expect(cardBody).not.toBeNull();
    await page.mouse.click(cardBody.x + cardBody.width / 2, cardBody.y + cardBody.height / 2);
    await expect(page).toHaveURL(/#scale$/);

    await page.getByRole('radio', { name: '没有', exact: true }).focus();
    await page.keyboard.press('3');
    await expect(page.getByRole('radio', { name: '有时', exact: true })).toBeChecked();
    await expect(page.getByRole('radio', { name: '有时', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('radio', { name: '经常', exact: true })).toBeFocused();
    await expect(page.getByRole('radio', { name: '有时', exact: true })).toBeChecked();
    await expect(page.getByRole('radio', { name: '经常', exact: true })).not.toBeChecked();
    await page.keyboard.press('Space');
    await expect(page.getByRole('radio', { name: '经常', exact: true })).toBeChecked();
    await page.getByRole('link', { name: '先天对照', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: '先天对照', exact: true })).toHaveAttribute('aria-current', 'page');
    const date = page.getByRole('group', { name: '出生日期（公历）', exact: true });
    await date.getByRole('textbox', { name: '年', exact: true }).focus();
    await page.keyboard.type('1980');
    await expect(date.getByRole('textbox', { name: '月', exact: true })).toBeFocused();
    await page.keyboard.type('03');
    await expect(date.getByRole('textbox', { name: '日', exact: true })).toBeFocused();
    await page.keyboard.press('Backspace');
    await expect(date.getByRole('textbox', { name: '月', exact: true })).toBeFocused();
    await date.getByRole('textbox', { name: '日', exact: true }).fill('12');
    for (const input of await date.getByRole('textbox').all()) {
      await expect(input).toHaveClass('num');
      await expect(input).toHaveCSS('font-variant-numeric', 'tabular-nums');
    }
    const gender = page.getByRole('radiogroup', { name: '量表所用性别', exact: true });
    await gender.getByRole('radio', { name: '男', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(gender.getByRole('radio', { name: '女', exact: true })).toBeChecked();
    await expect(gender.getByRole('radio', { name: '女', exact: true })).toBeFocused();
    await expect(gender.getByRole('radio', { name: '女', exact: true })).toHaveCSS('outline-width', '2px');
    await expect(page.locator('input[type="date"], input[type="radio"]')).toHaveCount(0);
    await screenshot(page, testInfo, `design-foundations-${theme}`);
    const scan = await scanAccessibility(page);
    await testInfo.attach('foundation-axe-results', { body: JSON.stringify(scan, null, 2), contentType: 'application/json' });
    expect(scan.violations).toEqual([]);

    const primaryPages = [
      ['/yunqi/current', page.getByRole('region', { name: '当步运', exact: true })],
      ['/yunqi/birth', page.getByRole('radio', { name: '按出生年份' })],
      ['/yunqi/constitution', page.getByRole('radio', { name: '男性量表' })],
    ];
    const requestedFonts = () => page.evaluate(() => performance.getEntriesByType('resource')
      .map(resource => new URL(resource.name).pathname).filter(path => path.endsWith('.woff2')).sort());
    for (const [path, ready] of primaryPages) {
      await page.goto(path);
      await expect(ready).toBeVisible();
      await settle(page);
      await page.evaluate(() => document.fonts.ready);
      expect(await requestedFonts(), path).toEqual(uiFonts);
    }

    // Add visible glyphs after inspecting the normal production views.
    const cases = [
      { id: 'common-sans', token: 'sans', glyph: '甲', face: /^YunQiUISans-/ },
      { id: 'common-serif', token: 'serif', glyph: '甲', face: /^YunQiUISerif-/ },
      { id: 'rare-sans', token: 'sans', glyph: '龘', face: /^NotoSansSC-/ },
      { id: 'rare-serif', token: 'serif', glyph: '龘', face: /^NotoSerifSC-/ },
    ];
    await page.evaluate(async probes => {
      const root = document.querySelector('.theme-root');
      for (const { id, token, glyph } of probes) {
        const span = document.createElement('span');
        span.id = id;
        span.style.font = `600 24px var(--font-${token})`;
        span.textContent = glyph;
        root.appendChild(span);
        span.getBoundingClientRect();
      }
      await document.fonts.ready;
    }, cases.map(({ id, token, glyph }) => ({ id, token, glyph })));
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument');
      for (const { id, face } of cases) {
        const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + id });
        const rendered = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        expect(rendered.fonts, `Font painting #${id}`).toEqual([
          expect.objectContaining({ postScriptName: expect.stringMatching(face), isCustomFont: true, glyphCount: 1 }),
        ]);
      }
    } finally {
      await cdp.detach();
    }
    expect(await requestedFonts()).toEqual([
      '/fonts/NotoSansSC-VF.woff2', '/fonts/NotoSerifSC-VF.woff2',
      '/fonts/YunQiUISans-VF.woff2', '/fonts/YunQiUISerif-VF.woff2',
    ]);
  });
}
