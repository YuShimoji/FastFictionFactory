// Run with Playwright on NODE_PATH and Chrome installed: node check.cjs [output directory]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(process.argv[2] || 'D:/AI-Runs/FastFictionFactory/walkthrough/FF-028');

async function run(layout) {
  const output = path.join(root, layout);
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'walkthrough-'));
  const steps = [];
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('fff.walkthrough.v1')));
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
    await page.goto(pathToFileURL(path.join(__dirname, 'index.html')).href + '#' + layout);
    assert.equal(await page.locator('[aria-current]').innerText(), '配置 ' + layout);
  }
  const click = async id => {
    const target = page.locator('#' + id);
    if (layout === 'B' && /^(scene|gap)-/.test(id) && !await target.isVisible()) {
      const before = await saved();
      await page.locator('#list-').click();
      assert.deepEqual(await saved(), before);
      assert.equal(await page.locator('.columns > :visible').count(), 1);
    }
    const label = await target.innerText();
    await target.click();
    const copy = await page.locator('h1, h2, .frame, .track, p, button:not(#list-, #detail-)')
      .evaluateAll(nodes => nodes.map(node => node.textContent.trim()).sort());
    steps.push({ id, label, state: await saved(), copy });
  };
  const shot = async name => {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
      if (await page.locator('#reset-').count()) {
        assert.ok(await page.locator('#reset-').evaluate(el => el.offsetHeight < 60));
      }
      await page.screenshot({ path: path.join(output, name + '-' + width + '.png'), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  };
  const snapshot = () => page.evaluate(() => ({
    selected: [...document.querySelectorAll('[aria-pressed=true]')].map(b => b.id),
    order: [...document.querySelectorAll('[data-action=select]')].map(b => b.id),
    back: document.querySelector('#back-').textContent,
    failure: document.querySelector('.error').innerText,
    saved: JSON.parse(localStorage.getItem('fff.walkthrough.v1'))
  }));
  try {
    await open();
    const initial = await saved();
    await shot('01-start');
    const read = selector => page.locator(selector).innerText();
    const job = () => page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('fff.walkthrough.v1'));
      return saved.jobs[saved.active];
    });
    const mark = async () => [await read('h1'), await read('.frame'), await read('#note')];
    await click('mark-');
    const coinMark = await mark();
    await click('edit-');
    await click('select-pair');
    await click('get-');
    const before = await snapshot();
    assert.deepEqual(before.selected, ['work-gloves', 'scene-shop', 'gap-coin', 'select-pair']);
    assert.match(before.back, /店主が硬貨を確かめる/);
    assert.match(before.failure, /取得失敗/);
    await shot('02-failure');
    for (const next of [layout === 'A' ? 'B' : 'A', layout]) {
      await page.locator(`a[href="#${next}"]`).click();
      await page.locator(`a[aria-current][href="#${next}"]`).waitFor();
      assert.deepEqual(await snapshot(), before);
    }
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
    if (layout === 'A') assert.equal(await page.evaluate(() => document.activeElement.id), 'gap-coin');
    else {
      assert.ok(await page.locator('.frame').isVisible());
      await page.locator('#list-').click();
      await page.locator('#detail-').click();
      assert.ok(await page.locator('.frame').isVisible());
    }
    assert.equal(await page.locator('#scene-shop').getAttribute('aria-pressed'), 'true');
    assert.match(await read('#work-gloves'), /取得失敗/);
    await shot('06-back');
    await click('gap-coin');
    await click('apply-');
    assert.equal((await job()).output, undefined);
    await click('mark-');
    await click('edit-');
    assert.equal((await job()).gap, null);
    await click('export-');
    assert.equal((await job()).adopted, undefined);
    const cue = () => page.locator('.track').evaluate(el => ({
      event: el.dataset.event, time: el.querySelector('b').innerText, label: el.innerText
    }));
    await click('old-');
    const old = await cue();
    assert.equal(old.time, '3:20');
    assert.match(old.label, /未着/);
    await shot('07-old');
    await click('new-');
    await click('adopt-');
    const updated = await cue();
    assert.equal(updated.time, '3:35');
    assert.equal(old.event, 'strike');
    assert.equal(updated.event, old.event);
    for (const item of [old, updated]) assert.match(item.label, /店主が硬貨を打ち合わせる/);
    assert.match(updated.label, /二度続けて鳴る/);
    await shot('08-new');
    await click('old-');
    await page.reload();
    assert.deepEqual(await cue(), old);
    assert.equal((await job()).adopted, true);
    await click('new-');
    assert.deepEqual(await cue(), updated);
    await click('mark-');
    const returned = await mark();
    assert.deepEqual(returned, coinMark);
    assert.deepEqual(await cue(), old);
    await shot('09-mark');
    await click('home-');
    assert.equal(await read('h1'), '作品と仕事を選ぶ');
    assert.match(await read('#work-gloves'), /前回の続き.*硬貨音の取得/s);
    assert.doesNotMatch(await read('#work-stars'), /前回/);
    await shot('10-jobs');
    await click('work-stars');
    await click('mark-');
    const springMark = await mark();
    assert.match(springMark[1], /終盤/);
    await click('edit-');
    const original = (await job()).draft;
    assert.equal(original.first.photo, original.end.photo);
    await click('crop-寄り');
    await context.close();
    await open();
    const revised = (await job()).draft;
    assert.equal(original.first.crop, '全景');
    assert.deepEqual(revised, { ...original, first: { ...original.first, crop: '寄り' } });
    const impact = await read('.impact');
    assert.match(impact, /直接変更.*初出.*全景 → 寄り.*不変.*終盤.*全景/s);
    await shot('11-impact');
    await click('scene-end');
    assert.match(await read('.frame'), /全景/);
    await click('mark-');
    assert.deepEqual(await mark(), springMark);
    await click('alternate-');
    assert.deepEqual((await job()).alternate, original);
    await click('scene-end');
    await click('crop-寄り');
    await page.reload();
    const alternate = (await job()).alternate;
    assert.equal(alternate.end.crop, '寄り');
    await shot('12-alternate');
    await click('draft-');
    const preserved = (await job()).draft;
    assert.deepEqual(preserved, revised);
    assert.match(await read('.frame'), /終盤.*全景/s);
    await shot('13-preserved');
    await click('work-gloves');
    assert.deepEqual(await mark(), coinMark);
    // 採用後に選び直しても、書き出し済みの新版は書き出し直すまで変わらない。
    await click('draft-');
    await click('gap-coin');
    await click('select-single');
    await click('get-');
    await click('apply-');
    assert.equal((await job()).draft.shop.sound, 'single');
    assert.equal((await job()).output.shop.sound, 'pair');
    await shot('14-reselected');
    await click('export-');
    assert.equal((await job()).output.shop.sound, 'single');
    assert.equal((await job()).adopted, undefined);
    const completed = await saved();
    page.once('dialog', dialog => dialog.dismiss());
    await click('reset-');
    assert.deepEqual(await saved(), completed);
    for (const id of ['gloves', 'stars']) {
      await click('work-' + id);
      const beforeReset = await saved();
      page.once('dialog', dialog => dialog.accept());
      await click('reset-');
      await page.reload();
      beforeReset.jobs[id] = initial.jobs[id];
      assert.deepEqual(await saved(), beforeReset);
    }
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(output, 'check.json'), JSON.stringify({
      before, reopened, resumed, coinMark, old, updated, returned, springMark,
      original, revised, impact, alternate, preserved, steps,
      検証外: '固定の見本による取得・書き出し・時刻と印の内容、実素材の画と聴感、時間衝突、本人の操作評価'
    }, null, 2));
    console.log(layout, 'PASS offline restart, sort, resume, retry, version comparison, mark, jobs, crop, alternate, reset');
    return steps;
  } finally {
    await context?.close();
  }
}
async function compare() {
  const a = await run('A');
  const b = await run('B');
  assert.deepEqual(b, a);
  console.log('PASS identical actions, labels and saved states:', a.length);
}
compare().catch(error => { console.error(error); process.exitCode = 1; });
