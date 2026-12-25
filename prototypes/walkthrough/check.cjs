// Run with Playwright on NODE_PATH and Chrome installed: node check.cjs [output directory]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const output = path.resolve(process.argv[2] || 'D:/AI-Runs/FastFictionFactory/walkthrough/FF-030');
const indexUrl = pathToFileURL(path.join(__dirname, 'index.html')).href;

async function diffPng(page, bufA, bufB) {
  const dataA = 'data:image/png;base64,' + bufA.toString('base64');
  const dataB = 'data:image/png;base64,' + bufB.toString('base64');
  return page.evaluate(async ([srcA, srcB]) => {
    const load = src => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to decode screenshot PNG'));
      img.src = src;
    });
    const [imgA, imgB] = await Promise.all([load(srcA), load(srcB)]);
    if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
      return {
        widthA: imgA.width, heightA: imgA.height,
        widthB: imgB.width, heightB: imgB.height,
        sizeMismatch: true,
        changedPixels: imgA.width * imgA.height,
        changedRatio: 1,
        meanAbsDiff: 255
      };
    }
    const w = imgA.width;
    const h = imgA.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imgA, 0, 0);
    const a = ctx.getImageData(0, 0, w, h).data;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(imgB, 0, 0);
    const b = ctx.getImageData(0, 0, w, h).data;
    let changedPixels = 0;
    let absSum = 0;
    const totalPixels = w * h;
    for (let i = 0; i < a.length; i += 4) {
      const dr = Math.abs(a[i] - b[i]);
      const dg = Math.abs(a[i + 1] - b[i + 1]);
      const db = Math.abs(a[i + 2] - b[i + 2]);
      const da = Math.abs(a[i + 3] - b[i + 3]);
      if (dr + dg + db + da > 0) changedPixels++;
      absSum += (dr + dg + db) / 3;
    }
    return {
      width: w,
      height: h,
      sizeMismatch: false,
      totalPixels,
      changedPixels,
      changedRatio: Number((changedPixels / totalPixels).toFixed(6)),
      meanAbsDiff: Number((absSum / totalPixels).toFixed(4))
    };
  }, [dataA, dataB]);
}

function parseSeconds(mmss) {
  const [m, s] = mmss.trim().split(':').map(Number);
  return m * 60 + s;
}

async function waitForImages(page) {
  await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('img')];
    await Promise.all(imgs.map(img => {
      if (img.complete) return Promise.resolve();
      return new Promise(resolve => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }));
  });
}

async function assertImagesLoaded(page, label) {
  await waitForImages(page);
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll('img')]
      .filter(img => !img.complete || img.naturalWidth === 0)
      .map(img => img.src)
  );
  assert.deepEqual(broken, [], `${label}: broken images`);
}

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'walkthrough-ff030-'));
  const errors = [];
  const consoleErrors = [];
  let context;
  let page;

  async function open() {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chrome',
      headless: true,
      offline: true,
      viewport: { width: 1280, height: 800 }
    });
    page = context.pages()[0];
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('request', r => {
      const url = r.url();
      if (!url.startsWith('file:') && !url.startsWith('data:')) {
        errors.push(`external-request: ${url}`);
      }
    });
    await page.goto(indexUrl);
    await assertImagesLoaded(page, 'open');
  }

  async function shot(name) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await waitForImages(page);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      assert.ok(
        overflow.scrollWidth <= overflow.innerWidth,
        `${name} @ ${width}px overflow: ${overflow.scrollWidth} > ${overflow.innerWidth}`
      );
      const primaryCount = await page.locator('button.go:visible').count();
      assert.ok(primaryCount <= 1, `${name} @ ${width}px has ${primaryCount} primary buttons`);
      await page.screenshot({
        path: path.join(output, `${name}-${width}.png`),
        fullPage: true
      });
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await waitForImages(page);
  }

  try {
    await open();

    // 1. 初期状態の確認（案1・不要ボタンなし・素材表示・声不足）
    const bodyText = await page.locator('body').innerText();
    assert.match(bodyText, /双子の星/);
    assert.match(bodyText, /泉で傷を洗う/);
    assert.match(bodyText, /録音がまだありません/);
    assert.match(bodyText, /試作用の見本/);
    assert.match(bodyText, /Alexthomascv/);
    assert.match(bodyText, /Koichi Hayakawa/);
    assert.match(bodyText, /Alpsdake/);
    assert.match(bodyText, /流れる水の動画/);
    assert.equal(await page.locator('[data-action="select-scene"]').count(), 5);
    assert.equal(await page.locator('button.go:visible').count(), 1);
    assert.equal(await page.locator('a[href="#A"], a[href="#B"]').count(), 0);
    for (const forbidden of ['配置 A', '配置 B', '別の作品を開く', 'ほかの画を探す', '水の音を聴いてみる', '旧版から別案', '元の印']) {
      assert.ok(!bodyText.includes(forbidden), `unexpected UI text: ${forbidden}`);
    }
    const stripUrls = await page.evaluate(() =>
      [...document.querySelectorAll('.strip img')].map(img => img.src)
    );
    assert.equal(stripUrls.length, 4);
    for (const url of stripUrls) {
      assert.match(url, /^file:\/\/\/D:\/AI-Runs\/FastFictionFactory\/materials\//);
    }

    assert.equal(await page.locator('.stage-media').getAttribute('data-scene-id'), 'spring-wash');
    assert.equal(await page.locator('.stage-media').getAttribute('data-crop-id'), 'wide');
    const firstBeforePng = await page.locator('.stage-media').screenshot();
    const stripFirstBeforePng = await page.locator('[data-action="select-scene"][data-scene-id="spring-wash"] .crop-box').screenshot();
    const stripEndBeforePng = await page.locator('[data-action="select-scene"][data-scene-id="spring-return"] .crop-box').screenshot();
    await shot('01-start');

    // 2. 再生で時刻が進み、境界（1:10）をまたぐと中央の画が自動で切り替わる
    const startSec = parseSeconds(await page.locator('#current-time').innerText());
    assert.equal(startSec, 84);
    await page.locator('#play-btn').click();
    await page.waitForTimeout(1300);
    await page.locator('#play-btn').click();
    const afterPlaySec = parseSeconds(await page.locator('#current-time').innerText());
    assert.ok(afterPlaySec > startSec, `playback did not advance: ${startSec} -> ${afterPlaySec}`);

    const scrubberHandle = await page.locator('#scrubber').elementHandle();
    await page.locator('#scrubber').fill('68.5');
    await page.locator('#scrubber').dispatchEvent('input');
    await assertImagesLoaded(page, 'seek-night');
    assert.equal(await page.locator('.stage-media').getAttribute('data-scene-id'), 'night-duo');
    const sameScrubber = await page.evaluate(el => el === document.getElementById('scrubber'), scrubberHandle);
    assert.equal(sameScrubber, true, 'scrubber element must persist across scene boundary during drag');
    await scrubberHandle.dispose();
    await page.locator('#scrubber').dispatchEvent('change');
    await page.locator('#play-btn').click();
    await page.waitForFunction(() => {
      const stage = document.querySelector('.stage-media');
      return stage && stage.getAttribute('data-scene-id') === 'spring-wash';
    }, { timeout: 4000 });
    await page.locator('#play-btn').click();
    await assertImagesLoaded(page, 'crossed-boundary');
    await shot('02-playing');

    // 3. 帯のクリックで各場面へ移動（不足場面・終盤の元の画）
    await page.locator('[data-action="select-scene"][data-scene-id="collapse-rescue"]').click();
    assert.equal(await page.locator('.stage-media').getAttribute('data-scene-id'), 'collapse-rescue');
    assert.match(await page.locator('.stage-media').innerText(), /画がまだありません/);
    assert.match(await page.locator('.stage-media').innerText(), /不足/);
    await shot('03-missing');

    await page.locator('[data-action="select-scene"][data-scene-id="spring-return"]').click();
    await assertImagesLoaded(page, 'end-before');
    assert.equal(await page.locator('.stage-media').getAttribute('data-scene-id'), 'spring-return');
    assert.equal(await page.locator('#current-time').innerText(), '8:35');
    const endBeforePng = await page.locator('.stage-media').screenshot();
    await shot('04-end-before');

    // 4. 1:10 泉で傷を洗うを「寄った画に替える」→ 中央・帯が変わり、終盤は不変
    await page.locator('[data-action="select-scene"][data-scene-id="spring-wash"]').click();
    await assertImagesLoaded(page, 'wash-before-swap');
    assert.equal(await page.locator('#current-time').innerText(), '1:10');
    await page.locator('[data-action="swap-crop"]').click();
    await assertImagesLoaded(page, 'wash-after-swap');
    assert.equal(await page.locator('.stage-media').getAttribute('data-crop-id'), 'near');
    assert.equal(await page.locator('[data-action="select-scene"][data-scene-id="spring-wash"]').getAttribute('data-crop-id'), 'near');
    assert.equal(await page.locator('[data-action="select-scene"][data-scene-id="spring-return"]').getAttribute('data-crop-id'), 'wide');
    const statusText = await page.locator('.status-box').innerText();
    assert.match(statusText, /替えました/);
    assert.match(statusText, /8:35 泉へ戻る（全体のまま）/);
    assert.equal(await page.locator('button.go:visible').count(), 1);
    const firstAfterPng = await page.locator('.stage-media').screenshot();
    const stripFirstAfterPng = await page.locator('[data-action="select-scene"][data-scene-id="spring-wash"] .crop-box').screenshot();
    const stripEndAfterPng = await page.locator('[data-action="select-scene"][data-scene-id="spring-return"] .crop-box').screenshot();
    await shot('05-swapped');

    // 5. 前の画と見比べる
    await page.locator('[data-action="toggle-compare"]').click();
    await assertImagesLoaded(page, 'compare');
    const compareCards = page.locator('.compare-card .crop-box');
    assert.equal(await compareCards.count(), 2);
    assert.equal(await page.locator('.inspector .preview-block').count(), 0, 'compare mode should not duplicate previous thumbnail in inspector');
    const cmpBeforePng = await compareCards.nth(0).screenshot();
    const cmpAfterPng = await compareCards.nth(1).screenshot();
    const compareDiff = await diffPng(page, cmpBeforePng, cmpAfterPng);
    assert.ok(compareDiff.changedRatio > 0.5, `compare images too similar: ${JSON.stringify(compareDiff)}`);
    await shot('06-compare');
    await page.locator('[data-action="toggle-compare"]').click();
    await assertImagesLoaded(page, 'compare-closed');

    // 6. 閉じて開き直しても残る
    await context.close();
    await open();
    assert.equal(await page.locator('.stage-media').getAttribute('data-scene-id'), 'spring-wash');
    assert.equal(await page.locator('.stage-media').getAttribute('data-crop-id'), 'near');
    assert.equal(await page.locator('[data-action="select-scene"][data-scene-id="spring-return"]').getAttribute('data-crop-id'), 'wide');
    assert.match(await page.locator('.status-box').innerText(), /替えました/);
    assert.equal(await page.locator('[data-action="toggle-compare"]').count(), 1);
    assert.equal(await page.locator('[data-action="revert-crop"]').count(), 1);
    const firstReopenedPng = await page.locator('.stage-media').screenshot();
    await shot('07-reopened');

    // 7. 再開後に終盤を開き、替える前と画素が完全一致することを確かめる
    await page.locator('[data-action="select-scene"][data-scene-id="spring-return"]').click();
    await assertImagesLoaded(page, 'end-after');
    assert.equal(await page.locator('.stage-media').getAttribute('data-crop-id'), 'wide');
    assert.match(await page.locator('.status-box').innerText(), /「全体」のまま/);
    const endAfterPng = await page.locator('.stage-media').screenshot();
    await shot('08-end-after');

    // 8. 序盤へ戻って「元の画に戻す」→ 画素が元に戻る
    await page.locator('[data-action="select-scene"][data-scene-id="spring-wash"]').click();
    await assertImagesLoaded(page, 'wash-before-revert');
    await page.locator('[data-action="revert-crop"]').click();
    await assertImagesLoaded(page, 'wash-reverted');
    assert.equal(await page.locator('.stage-media').getAttribute('data-crop-id'), 'wide');
    assert.match(await page.locator('.status-box').innerText(), /戻しました/);
    const firstRevertedPng = await page.locator('.stage-media').screenshot();
    await shot('09-reverted');

    // 9. 画素差分の検証
    // 注意: 01-start の stage には tag が無いので、05-swapped は tag ありで比較する。
    // 中央の画そのもの（crop-box 内）ではなく stage-media 全体の比較に加え、
    // 09-reverted と 01-start（どちらも tag なし・全体）の完全一致も確認する。
    const firstSwapDiff = await diffPng(page, firstBeforePng, firstAfterPng);
    const endUnchangedDiff = await diffPng(page, endBeforePng, endAfterPng);
    const reopenPersistedDiff = await diffPng(page, firstAfterPng, firstReopenedPng);
    const revertRestoredDiff = await diffPng(page, firstBeforePng, firstRevertedPng);
    const stripFirstDiff = await diffPng(page, stripFirstBeforePng, stripFirstAfterPng);
    const stripEndDiff = await diffPng(page, stripEndBeforePng, stripEndAfterPng);

    assert.ok(firstSwapDiff.changedPixels > 0 && firstSwapDiff.changedRatio > 0.5,
      `first scene pixels should differ strongly: ${JSON.stringify(firstSwapDiff)}`);
    assert.equal(endUnchangedDiff.changedPixels, 0,
      `end scene pixels must be unchanged: ${JSON.stringify(endUnchangedDiff)}`);
    assert.equal(reopenPersistedDiff.changedPixels, 0,
      `reopened first scene pixels must match swapped: ${JSON.stringify(reopenPersistedDiff)}`);
    assert.equal(revertRestoredDiff.changedPixels, 0,
      `reverted first scene pixels must match initial: ${JSON.stringify(revertRestoredDiff)}`);
    assert.ok(stripFirstDiff.changedPixels > 0 && stripFirstDiff.changedRatio > 0.2,
      `strip thumbnail for changed scene should change: ${JSON.stringify(stripFirstDiff)}`);
    assert.equal(stripEndDiff.changedPixels, 0,
      `strip thumbnail for unchanged scene must not change: ${JSON.stringify(stripEndDiff)}`);

    // 10. 欠損画像のフォールバック確認（要素に error を発火させ「不足」表示へ切り替わる）
    await page.evaluate(() => {
      const img = document.querySelector('.stage-media img');
      img.dispatchEvent(new Event('error'));
    });
    const fallbackText = await page.locator('.stage-media').innerText();
    assert.match(fallbackText, /不足/);
    assert.match(fallbackText, /Stream_with_pebbles\.jpg/);

    assert.deepEqual(errors, [], `unexpected runtime/network errors: ${errors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `unexpected console errors: ${consoleErrors.join('; ')}`);

    const report = {
      passed: true,
      url: indexUrl,
      playback: { startSec, afterPlaySec, crossedBoundaryTo: 'spring-wash' },
      pixelDiffs: {
        firstBeforeVsAfter: firstSwapDiff,
        endBeforeVsAfter: endUnchangedDiff,
        firstAfterVsReopened: reopenPersistedDiff,
        firstBeforeVsReverted: revertRestoredDiff,
        compareBeforeVsAfter: compareDiff,
        stripFirstBeforeVsAfter: stripFirstDiff,
        stripEndBeforeVsAfter: stripEndDiff
      },
      viewportsChecked: [1280, 390],
      screenshots: fs.readdirSync(output).filter(f => f.endsWith('.png')).sort(),
      note: '自動操作と画素差分の確認のみ。使いやすさの合否は含まない。'
    };
    fs.writeFileSync(path.join(output, 'check.json'), JSON.stringify(report, null, 2));
    console.log('PASS FF-030', JSON.stringify(report.pixelDiffs));
  } finally {
    await context?.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
