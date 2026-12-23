// Run with Playwright on NODE_PATH and Chrome installed: node check.cjs [output directory]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const output = path.resolve(process.argv[2] || 'D:/AI-Runs/FastFictionFactory/walkthrough');
const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'walkthrough-'));
fs.mkdirSync(output, { recursive: true });

async function run() {
  const errors = [];
  let context, page;
  async function open() {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chrome', headless: true, offline: true, viewport: { width: 1280, height: 800 }
    });
    page = context.pages()[0];
    page.setDefaultTimeout(4000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (!r.url().startsWith('file:')) errors.push(r.url()); });
    await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href);
  }
  const click = id => page.locator('#' + id).click();
  const shot = name => page.screenshot({ path: path.join(output, name + '.png'), fullPage: true });
  const snapshot = () => page.evaluate(() => ({
    selected: [...document.querySelectorAll('[aria-pressed=true]')].map(b => b.id),
    order: [...document.querySelectorAll('[data-action=select]')].map(b => b.id),
    back: document.querySelector('#back-').textContent,
    failure: document.querySelector('.error').innerText,
    saved: JSON.parse(localStorage.getItem('fff.walkthrough.v1'))
  }));
  try {
    await open();
    await shot('01-start');
    await click('gap-coin');
    await click('select-pair');
    await click('get-');
    const before = await snapshot();
    assert.deepEqual(before.selected, ['work-gloves', 'scene-shop', 'gap-coin', 'select-pair']);
    assert.match(before.back, /店主が硬貨を確かめる/);
    assert.match(before.failure, /取得失敗/);
    await shot('02-failure');
    await context.close();
    await open();
    const reopened = await snapshot();
    assert.deepEqual(reopened, before);
    await page.reload();
    assert.deepEqual(await snapshot(), before);
    await shot('03-reopened');
    await click('sort-');
    const sorted = await snapshot();
    assert.deepEqual(sorted.order, before.order.slice().reverse());
    assert.deepEqual(sorted.selected, before.selected);
    await click('work-stars');
    await click('scene-end');
    await shot('04-stars');
    await context.close();
    await open();
    assert.equal(await page.locator('#scene-end').getAttribute('aria-pressed'), 'true');
    await click('work-gloves');
    const resumed = await snapshot();
    assert.deepEqual(resumed.saved.jobs.gloves, sorted.saved.jobs.gloves);
    assert.deepEqual(resumed.selected, before.selected);
    assert.deepEqual(resumed.order, sorted.order);
    assert.equal(resumed.failure, before.failure);
    assert.equal(resumed.back, before.back);
    await shot('05-resumed');
    await click('select-single');
    assert.equal(await page.locator('.error').count(), 0);
    await click('select-pair');
    await click('get-');
    assert.match((await snapshot()).failure, /2回/);
    await click('back-');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'gap-coin');
    assert.equal(await page.locator('#scene-shop').getAttribute('aria-pressed'), 'true');
    await shot('06-back');
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'check.json'), JSON.stringify({ before, reopened, resumed }, null, 2));
    console.log('PASS offline restart, reload, sort, switch, resume, retry, return');
  } finally {
    await context?.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
