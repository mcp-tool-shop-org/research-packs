import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'astro';

const HANDBOOK_ROUTES = [
  'handbook/architecture/',
  'handbook/getting-started/',
  'handbook/',
  'handbook/reading-packs/',
  'handbook/reference/',
];

const ALL_ROUTES = ['', ...HANDBOOK_ROUTES];

function relativeLuminance(rgbStr) {
  const nums = rgbStr.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 3) return null;
  const [r, g, b] = nums.slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(c1, c2) {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  if (l1 === null || l2 === null) return 0;
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

async function assertAccessibleTables(page, route) {
  const tableInfo = await page.evaluate(() => {
    const tables = Array.from(document.querySelectorAll('.sl-markdown-content table'));
    return tables.map((table) => {
      const parent = table.parentElement;
      const ths = Array.from(table.querySelectorAll('thead th'));
      return {
        wrapped: Boolean(parent && parent.classList.contains('st-table-wrap')),
        tabindex: parent?.getAttribute('tabindex') ?? null,
        role: parent?.getAttribute('role') ?? null,
        ariaLabel: parent?.getAttribute('aria-label') ?? null,
        wrapperOverflowX: parent ? getComputedStyle(parent).overflowX : null,
        tableOverflowX: getComputedStyle(table).overflowX,
        tableDisplay: getComputedStyle(table).display,
        missingScopeCount: ths.filter((th) => th.getAttribute('scope') !== 'col').length,
      };
    });
  });

  for (const info of tableInfo) {
    assert.equal(info.wrapped, true, `${route}: table missing .st-table-wrap`);
    assert.equal(info.tabindex, '0', `${route}: .st-table-wrap missing tabindex="0"`);
    assert.equal(info.role, 'group', `${route}: .st-table-wrap missing role="group"`);
    assert.ok(info.ariaLabel && info.ariaLabel.trim().length > 0, `${route}: .st-table-wrap missing aria-label`);
    assert.equal(info.wrapperOverflowX, 'auto', `${route}: .st-table-wrap overflowX must be auto`);
    assert.equal(info.tableOverflowX, 'visible', `${route}: inner table overflowX must be visible`);
    assert.equal(info.tableDisplay, 'table', `${route}: inner table display must be table`);
    assert.equal(info.missingScopeCount, 0, `${route}: thead th missing scope="col"`);
  }
}

const server = await preview({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--disable-gpu'],
  });
  const base = 'http://127.0.0.1:' + server.port + '/research-packs/';

  // 1. Mobile (320x700) light-mode pass across landing + handbook pages
  const mobilePage = await browser.newPage({ viewport: { width: 320, height: 700 }, colorScheme: 'light' });
  for (const path of ALL_ROUTES) {
    assert.equal((await mobilePage.goto(base + path)).status(), 200);
    assert.equal(await mobilePage.locator('h1').count(), 1);
    assert.equal(await mobilePage.evaluate(() => document.documentElement.scrollWidth), 320, path);
    if (path) {
      assert.equal(await mobilePage.locator('a.site-title img').first().getAttribute('alt'), '');
      const ratio = await mobilePage.evaluate(() => {
        const root = document.documentElement;
        const probe = document.createElement('a');
        root.append(probe);
        const luminance = (name) => {
          probe.style.color = 'var(--sl-color-' + name + ')';
          const [r, g, b] = getComputedStyle(probe).color.match(/\d+/g).map((v) => {
            const c = v / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const out = (luminance('bg') + 0.05) / (luminance('text-accent') + 0.05);
        probe.remove();
        return out;
      });
      assert.ok(ratio >= 4.5, path + ' contrast ' + ratio);
      const mobileSearchLabel = await mobilePage.locator('site-search button[data-open-modal]').getAttribute('aria-label');
      assert.equal(mobileSearchLabel, 'Search', path + ' mobile search aria-label');
      await assertAccessibleTables(mobilePage, path);
      console.log('mobile-light', path, ratio.toFixed(2));
      continue;
    }
    for (const selector of ['[data-copy-card] pre']) {
      const regions = mobilePage.locator(selector);
      assert.ok(await regions.count());
      for (const region of await regions.all()) {
        assert.equal(await region.getAttribute('tabindex'), '0');
        assert.ok(await region.getAttribute('aria-label'));
        assert.equal(await region.evaluate((el) => getComputedStyle(el).overflowX), 'auto');
      }
    }
    await mobilePage.keyboard.press('Tab');
    const footer = mobilePage.locator('footer a').first();
    await footer.focus({ timeout: 3000 });
    assert.equal(await footer.evaluate((el) => getComputedStyle(el).outlineColor), 'rgb(167, 243, 208)');
    assert.equal(
      await mobilePage.locator('button[data-site-theme-copy]').first().evaluate((el) => getComputedStyle(el).borderColor),
      'rgb(113, 113, 122)',
    );
  }
  await mobilePage.close();

  // 2. Desktop (1280x800) light & dark pass for WCAG 2.5.3 Label in Name, SC 1.4.11 search borders, & tables
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: theme });
    for (const path of HANDBOOK_ROUTES) {
      assert.equal((await page.goto(base + path)).status(), 200);
      await page.evaluate((t) => {
        document.documentElement.dataset.theme = t;
      }, theme);
      await assertAccessibleTables(page, `${theme}:${path}`);

      const searchMetrics = await page.evaluate(() => {
        const btn = document.querySelector('site-search button[data-open-modal]');
        const header = document.querySelector('header');
        if (!btn || !header) return null;
        const kbdCount = btn.querySelectorAll('kbd').length;
        const visibleText = (btn.innerText || '').trim();
        const ariaLabel = (btn.getAttribute('aria-label') || '').trim();
        const ariaKeyshortcuts = btn.getAttribute('aria-keyshortcuts');
        const btnStyle = getComputedStyle(btn);
        const headerStyle = getComputedStyle(header);
        return {
          kbdCount,
          visibleText,
          ariaLabel,
          ariaKeyshortcuts,
          borderColor: btnStyle.borderTopColor,
          btnBg: btnStyle.backgroundColor,
          headerBg: headerStyle.backgroundColor,
        };
      });

      assert.ok(searchMetrics, `${theme}:${path}: missing search button`);
      assert.equal(searchMetrics.kbdCount, 0, `${theme}:${path}: kbd still present inside search button`);
      assert.ok(searchMetrics.visibleText.length > 0, `${theme}:${path}: search button missing visible text`);
      assert.ok(
        searchMetrics.ariaLabel.toLowerCase().includes(searchMetrics.visibleText.toLowerCase()),
        `${theme}:${path}: aria-label "${searchMetrics.ariaLabel}" does not contain visible text "${searchMetrics.visibleText}"`,
      );
      assert.ok(searchMetrics.ariaKeyshortcuts, `${theme}:${path}: missing aria-keyshortcuts`);

      const vsBtnBg = contrastRatio(searchMetrics.borderColor, searchMetrics.btnBg);
      const vsHeaderBg = contrastRatio(searchMetrics.borderColor, searchMetrics.headerBg);
      assert.ok(vsBtnBg >= 3.0, `${theme}:${path}: search button border vs button bg ${vsBtnBg.toFixed(2)} < 3.0`);
      assert.ok(vsHeaderBg >= 3.0, `${theme}:${path}: search button border vs header bg ${vsHeaderBg.toFixed(2)} < 3.0`);

      // Verify unfocused search modal input border contrast on the handbook index page
      if (path === 'handbook/') {
        await page.locator('site-search button[data-open-modal]').click();
        const input = page.locator('#starlight__search .pagefind-ui__search-input');
        await input.waitFor({ state: 'visible', timeout: 5000 });
        await input.evaluate((el) => el.blur());
        const inputMetrics = await page.evaluate(() => {
          const inp = document.querySelector('#starlight__search .pagefind-ui__search-input');
          const dialog = document.querySelector('site-search dialog');
          if (!inp || !dialog) return null;
          const inpStyle = getComputedStyle(inp);
          const dlgStyle = getComputedStyle(dialog);
          return {
            borderColor: inpStyle.borderTopColor,
            inputBg: inpStyle.backgroundColor,
            dialogBg: dlgStyle.backgroundColor,
          };
        });
        assert.ok(inputMetrics, `${theme}:${path}: missing Pagefind search input`);
        const vsInputBg = contrastRatio(inputMetrics.borderColor, inputMetrics.inputBg);
        const vsDialogBg = contrastRatio(inputMetrics.borderColor, inputMetrics.dialogBg);
        assert.ok(vsInputBg >= 3.0, `${theme}:${path}: search input border vs input bg ${vsInputBg.toFixed(2)} < 3.0`);
        assert.ok(vsDialogBg >= 3.0, `${theme}:${path}: search input border vs dialog bg ${vsDialogBg.toFixed(2)} < 3.0`);
        console.log(
          `desktop-${theme}`,
          path,
          `btn=${vsBtnBg.toFixed(2)}/${vsHeaderBg.toFixed(2)}`,
          `input=${vsInputBg.toFixed(2)}/${vsDialogBg.toFixed(2)}`,
        );
      }
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}
